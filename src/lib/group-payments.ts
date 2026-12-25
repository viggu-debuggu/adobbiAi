import crypto from "node:crypto";
import type { GroupPaymentStatus } from "@prisma/client";
import type { AuthenticatedUser } from "./auth";
import {
  formatGroupOrderDetail,
  getGroupOrderForMember,
  loadAuthorizedGroup,
} from "./bill-splitter";
import { prisma } from "./db";
import { DomainError } from "./errors";

export interface GroupPaymentProviderRequest {
  groupOrderId: string;
  participantId: string;
  amountPaise: number;
  outcome: "PAID" | "FAILED";
  note?: string;
}

export interface GroupPaymentProviderResult {
  provider: string;
  status: GroupPaymentStatus;
  transactionRef: string;
  isDemo: boolean;
  note: string;
}

/**
 * Isolated payment gateway boundary.
 * No real card numbers, UPI PINs, or banking credentials are ever collected or stored.
 */
export interface GroupPaymentProvider {
  readonly providerName: string;
  processPayment(
    input: GroupPaymentProviderRequest
  ): Promise<GroupPaymentProviderResult>;
}

export class DemoGroupPaymentProvider implements GroupPaymentProvider {
  readonly providerName = "DEMO_PROVIDER";

  async processPayment(
    input: GroupPaymentProviderRequest
  ): Promise<GroupPaymentProviderResult> {
    const suffix = crypto.randomBytes(6).toString("hex").toUpperCase();
    const prefix = input.outcome === "PAID" ? "PAY-OK" : "PAY-FAIL";
    const defaultNote =
      input.outcome === "PAID"
        ? "Payment recorded successfully"
        : "Payment failed";

    return {
      provider: this.providerName,
      status: input.outcome,
      transactionRef: `${prefix}-${suffix}`,
      isDemo: true,
      note: input.note?.trim() || defaultNote,
    };
  }
}

const defaultPaymentProvider: GroupPaymentProvider =
  new DemoGroupPaymentProvider();

/**
 * Records a participant's simulated demo payment (PAID or FAILED) for their current
 * backend-computed bill share, preventing duplicate PAID settlements.
 */
export async function recordGroupParticipantDemoPayment(
  groupId: string,
  actingUser: AuthenticatedUser,
  input: {
    participantId: string;
    outcome: "PAID" | "FAILED";
    note?: string;
  },
  provider: GroupPaymentProvider = defaultPaymentProvider
) {
  const group = await loadAuthorizedGroup(groupId, actingUser.id);
  if (group.status === "CANCELLED") {
    throw new DomainError(
      "GROUP_CANCELLED",
      "Cannot process payments on a cancelled group order",
      409
    );
  }

  const participant = group.participants.find(
    (p) => p.id === input.participantId && p.isActive
  );
  if (!participant) {
    throw new DomainError(
      "PARTICIPANT_NOT_FOUND",
      "Active group participant not found",
      404
    );
  }

  if (
    group.organizerId !== actingUser.id &&
    participant.userId !== actingUser.id
  ) {
    throw new DomainError(
      "FORBIDDEN",
      "You can only simulate payment for your own group share",
      403
    );
  }

  if (!participant.isParticipating) {
    throw new DomainError(
      "PARTICIPANT_EXCLUDED",
      "Excluded participants have no payable share",
      409
    );
  }

  const detail = formatGroupOrderDetail(group, actingUser.id);
  const participantShare = detail.split.participants.find(
    (p) => p.participantId === participant.id
  );
  const sharePaise = participantShare?.payablePaise ?? 0;

  if (sharePaise <= 0) {
    throw new DomainError(
      "ZERO_PAYABLE_SHARE",
      "Participant currently owes ₹0; add dishes or adjust split before paying",
      409
    );
  }

  const paidAlreadyPaise = participant.payments
    .filter((p) => p.status === "PAID")
    .reduce((sum, p) => sum + p.amountPaise, 0);

  const amountDuePaise = sharePaise - paidAlreadyPaise;
  if (input.outcome === "PAID" && amountDuePaise <= 0) {
    throw new DomainError(
      "DUPLICATE_PAYMENT",
      "This participant's share is already marked PAID",
      409
    );
  }

  const chargeAmountPaise =
    input.outcome === "PAID"
      ? amountDuePaise
      : Math.max(0, amountDuePaise > 0 ? amountDuePaise : sharePaise);

  const providerRes = await provider.processPayment({
    groupOrderId: group.id,
    participantId: participant.id,
    amountPaise: chargeAmountPaise,
    outcome: input.outcome,
    note: input.note,
  });

  await prisma.$transaction(async (tx) => {
    const freshPayments = await tx.groupPayment.findMany({
      where: {
        groupOrderId: group.id,
        participantId: participant.id,
        status: "PAID",
      },
    });
    const freshPaidSum = freshPayments.reduce((s, r) => s + r.amountPaise, 0);
    if (providerRes.status === "PAID" && freshPaidSum >= sharePaise) {
      throw new DomainError(
        "DUPLICATE_PAYMENT",
        "This participant's share was already settled concurrently",
        409
      );
    }

    await tx.groupPayment.create({
      data: {
        groupOrderId: group.id,
        participantId: participant.id,
        amountPaise: chargeAmountPaise,
        status: providerRes.status,
        provider: providerRes.provider,
        transactionRef: providerRes.transactionRef,
        isDemo: providerRes.isDemo,
        note: providerRes.note,
      },
    });

    await tx.groupParticipant.update({
      where: { id: participant.id },
      data: { paymentStatus: providerRes.status },
    });
  });

  const updatedGroup = await getGroupOrderForMember(group.id, actingUser.id);
  return {
    group: updatedGroup,
    payment: {
      provider: providerRes.provider,
      isDemo: providerRes.isDemo,
      status: providerRes.status,
      transactionRef: providerRes.transactionRef,
      amountPaise: chargeAmountPaise,
      participantId: participant.id,
      groupOrderId: group.id,
      note: providerRes.note,
      recordedAt: new Date().toISOString(),
    },
  };
}
