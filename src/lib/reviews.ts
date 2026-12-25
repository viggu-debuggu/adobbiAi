import { prisma } from "./db";
import { DomainError } from "./errors";

export function sanitizeReviewText(raw?: string | null): string | null {
  if (!raw) return null;
  const cleaned = raw
    .replace(/<[^>]*>/g, "")
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 600);
  return cleaned.length > 0 ? cleaned : null;
}

async function verifyDeliveredOrderAccess(userId: string, orderId: string) {
  const order = await prisma.order.findFirst({
    where: { OR: [{ id: orderId }, { orderNumber: orderId }] },
    include: {
      restaurant: true,
      items: true,
    },
  });

  if (!order) {
    throw new DomainError("ORDER_NOT_FOUND", "Order not found", 404);
  }

  let authorized = order.userId === userId;
  if (!authorized) {
    const groupMember = await prisma.groupOrder.findFirst({
      where: {
        finalizedOrderId: order.id,
        OR: [
          { organizerId: userId },
          { participants: { some: { userId, isActive: true } } },
        ],
      },
      select: { id: true },
    });
    authorized = Boolean(groupMember);
  }

  if (!authorized) {
    throw new DomainError(
      "FORBIDDEN",
      "Only the customer or authorized group participants of this order can submit reviews",
      403
    );
  }

  if (order.status !== "DELIVERED") {
    throw new DomainError(
      "ORDER_NOT_DELIVERED",
      `Order ${order.orderNumber} is '${order.status}' and can only be reviewed after delivery`,
      409
    );
  }

  return order;
}

export async function submitDishReview(
  userId: string,
  input: {
    orderId: string;
    dishId: string;
    rating: number;
    reviewText?: string;
  }
) {
  const order = await verifyDeliveredOrderAccess(userId, input.orderId);
  const orderedItem = order.items.find((i) => i.dishId === input.dishId);
  if (!orderedItem) {
    throw new DomainError(
      "DISH_NOT_IN_ORDER",
      "You can only rate dishes included in this delivered order",
      400
    );
  }

  const sanitized = sanitizeReviewText(input.reviewText);

  const existing = await prisma.dishReview.findUnique({
    where: {
      orderId_userId_dishId: {
        orderId: order.id,
        userId,
        dishId: input.dishId,
      },
    },
  });
  if (existing) {
    throw new DomainError(
      "DUPLICATE_REVIEW",
      "You have already rated this dish for this order",
      409
    );
  }

  const created = await prisma.dishReview.create({
    data: {
      userId,
      orderId: order.id,
      dishId: input.dishId,
      restaurantId: order.restaurantId,
      rating: input.rating,
      reviewText: sanitized,
    },
    include: {
      user: { select: { profile: { select: { fullName: true } } } },
      dish: { select: { name: true } },
    },
  });

  return formatDishReview(created);
}

export async function updateDishReview(
  userId: string,
  reviewId: string,
  input: { rating?: number; reviewText?: string | null }
) {
  const existing = await prisma.dishReview.findUnique({
    where: { id: reviewId },
  });
  if (!existing) {
    throw new DomainError("REVIEW_NOT_FOUND", "Dish review not found", 404);
  }
  if (existing.userId !== userId) {
    throw new DomainError(
      "FORBIDDEN",
      "You cannot modify another user's review",
      403
    );
  }

  const sanitized =
    input.reviewText !== undefined
      ? sanitizeReviewText(input.reviewText)
      : existing.reviewText;

  const updated = await prisma.dishReview.update({
    where: { id: existing.id },
    data: {
      ...(input.rating !== undefined ? { rating: input.rating } : {}),
      ...(input.reviewText !== undefined ? { reviewText: sanitized } : {}),
    },
    include: {
      user: { select: { profile: { select: { fullName: true } } } },
      dish: { select: { name: true } },
    },
  });

  return formatDishReview(updated);
}

export async function deleteDishReview(userId: string, reviewId: string) {
  const existing = await prisma.dishReview.findUnique({
    where: { id: reviewId },
  });
  if (!existing) {
    throw new DomainError("REVIEW_NOT_FOUND", "Dish review not found", 404);
  }
  if (existing.userId !== userId) {
    throw new DomainError(
      "FORBIDDEN",
      "You cannot delete another user's review",
      403
    );
  }

  await prisma.dishReview.delete({ where: { id: existing.id } });
  return { deleted: true, id: existing.id };
}

export async function submitRestaurantReview(
  userId: string,
  input: {
    orderId: string;
    overallRating: number;
    foodQuality: number;
    packaging: number;
    deliveryExperience: number;
    comment?: string;
  }
) {
  const order = await verifyDeliveredOrderAccess(userId, input.orderId);
  const sanitized = sanitizeReviewText(input.comment);

  const existing = await prisma.restaurantReview.findUnique({
    where: {
      orderId_userId: {
        orderId: order.id,
        userId,
      },
    },
  });
  if (existing) {
    throw new DomainError(
      "DUPLICATE_REVIEW",
      "You have already reviewed this restaurant for this order",
      409
    );
  }

  const created = await prisma.restaurantReview.create({
    data: {
      userId,
      orderId: order.id,
      restaurantId: order.restaurantId,
      overallRating: input.overallRating,
      foodQuality: input.foodQuality,
      packaging: input.packaging,
      deliveryExperience: input.deliveryExperience,
      comment: sanitized,
    },
    include: {
      user: { select: { profile: { select: { fullName: true } } } },
      restaurant: { select: { name: true } },
    },
  });

  return formatRestaurantReview(created);
}

export async function updateRestaurantReview(
  userId: string,
  reviewId: string,
  input: {
    overallRating?: number;
    foodQuality?: number;
    packaging?: number;
    deliveryExperience?: number;
    comment?: string | null;
  }
) {
  const existing = await prisma.restaurantReview.findUnique({
    where: { id: reviewId },
  });
  if (!existing) {
    throw new DomainError(
      "REVIEW_NOT_FOUND",
      "Restaurant review not found",
      404
    );
  }
  if (existing.userId !== userId) {
    throw new DomainError(
      "FORBIDDEN",
      "You cannot modify another user's review",
      403
    );
  }

  const sanitized =
    input.comment !== undefined
      ? sanitizeReviewText(input.comment)
      : existing.comment;

  const updated = await prisma.restaurantReview.update({
    where: { id: existing.id },
    data: {
      ...(input.overallRating !== undefined
        ? { overallRating: input.overallRating }
        : {}),
      ...(input.foodQuality !== undefined
        ? { foodQuality: input.foodQuality }
        : {}),
      ...(input.packaging !== undefined ? { packaging: input.packaging } : {}),
      ...(input.deliveryExperience !== undefined
        ? { deliveryExperience: input.deliveryExperience }
        : {}),
      ...(input.comment !== undefined ? { comment: sanitized } : {}),
    },
    include: {
      user: { select: { profile: { select: { fullName: true } } } },
      restaurant: { select: { name: true } },
    },
  });

  return formatRestaurantReview(updated);
}

export async function deleteRestaurantReview(userId: string, reviewId: string) {
  const existing = await prisma.restaurantReview.findUnique({
    where: { id: reviewId },
  });
  if (!existing) {
    throw new DomainError(
      "REVIEW_NOT_FOUND",
      "Restaurant review not found",
      404
    );
  }
  if (existing.userId !== userId) {
    throw new DomainError(
      "FORBIDDEN",
      "You cannot delete another user's review",
      403
    );
  }

  await prisma.restaurantReview.delete({ where: { id: existing.id } });
  return { deleted: true, id: existing.id };
}

export async function getDishRatingsSummary(dishId: string) {
  const [agg, reviews] = await Promise.all([
    prisma.dishReview.aggregate({
      where: { dishId },
      _avg: { rating: true },
      _count: { _all: true },
    }),
    prisma.dishReview.findMany({
      where: { dishId },
      include: {
        user: { select: { profile: { select: { fullName: true } } } },
        dish: { select: { name: true } },
      },
      orderBy: { updatedAt: "desc" },
      take: 15,
    }),
  ]);

  return {
    dishId,
    reviewCount: agg._count._all,
    averageRating:
      agg._avg.rating != null ? Number(agg._avg.rating.toFixed(2)) : null,
    reviews: reviews.map(formatDishReview),
  };
}

export async function getRestaurantRatingsSummary(restaurantId: string) {
  const [agg, dishAgg, reviews, dishReviews] = await Promise.all([
    prisma.restaurantReview.aggregate({
      where: { restaurantId },
      _avg: {
        overallRating: true,
        foodQuality: true,
        packaging: true,
        deliveryExperience: true,
      },
      _count: { _all: true },
    }),
    prisma.dishReview.groupBy({
      by: ["dishId"],
      where: { restaurantId },
      _avg: { rating: true },
      _count: { _all: true },
    }),
    prisma.restaurantReview.findMany({
      where: { restaurantId },
      include: {
        user: { select: { profile: { select: { fullName: true } } } },
        restaurant: { select: { name: true } },
      },
      orderBy: { updatedAt: "desc" },
      take: 15,
    }),
    prisma.dishReview.findMany({
      where: { restaurantId },
      include: {
        user: { select: { profile: { select: { fullName: true } } } },
        dish: { select: { name: true } },
      },
      orderBy: { updatedAt: "desc" },
      take: 15,
    }),
  ]);

  return {
    restaurantId,
    reviewCount: agg._count._all,
    averageRating:
      agg._avg.overallRating != null
        ? Number(agg._avg.overallRating.toFixed(2))
        : null,
    subRatings: {
      foodQuality:
        agg._avg.foodQuality != null
          ? Number(agg._avg.foodQuality.toFixed(2))
          : null,
      packaging:
        agg._avg.packaging != null
          ? Number(agg._avg.packaging.toFixed(2))
          : null,
      deliveryExperience:
        agg._avg.deliveryExperience != null
          ? Number(agg._avg.deliveryExperience.toFixed(2))
          : null,
    },
    dishAverages: dishAgg.map((d) => ({
      dishId: d.dishId,
      reviewCount: d._count._all,
      averageRating:
        d._avg.rating != null ? Number(d._avg.rating.toFixed(2)) : null,
    })),
    reviews: reviews.map(formatRestaurantReview),
    recentDishReviews: dishReviews.map(formatDishReview),
  };
}

export async function getOrderReviewsForUser(userId: string, orderId: string) {
  const order = await prisma.order.findFirst({
    where: { OR: [{ id: orderId }, { orderNumber: orderId }] },
    include: { restaurant: true },
  });
  if (!order) {
    throw new DomainError("ORDER_NOT_FOUND", "Order not found", 404);
  }

  let authorized = order.userId === userId;
  if (!authorized) {
    const groupMember = await prisma.groupOrder.findFirst({
      where: {
        finalizedOrderId: order.id,
        OR: [
          { organizerId: userId },
          { participants: { some: { userId, isActive: true } } },
        ],
      },
      select: { id: true },
    });
    authorized = Boolean(groupMember);
  }
  if (!authorized) {
    throw new DomainError("FORBIDDEN", "Access denied to order reviews", 403);
  }

  const [myDishReviews, myRestaurantReview, restaurantSummary] =
    await Promise.all([
      prisma.dishReview.findMany({
        where: { orderId: order.id, userId },
        include: {
          user: { select: { profile: { select: { fullName: true } } } },
          dish: { select: { name: true } },
        },
        orderBy: { createdAt: "asc" },
      }),
      prisma.restaurantReview.findUnique({
        where: { orderId_userId: { orderId: order.id, userId } },
        include: {
          user: { select: { profile: { select: { fullName: true } } } },
          restaurant: { select: { name: true } },
        },
      }),
      getRestaurantRatingsSummary(order.restaurantId),
    ]);

  return {
    orderId: order.id,
    eligible: order.status === "DELIVERED",
    myDishReviews: myDishReviews.map(formatDishReview),
    myRestaurantReview: myRestaurantReview
      ? formatRestaurantReview(myRestaurantReview)
      : null,
    restaurantSummary,
  };
}

function formatDishReview(row: {
  id: string;
  userId: string;
  orderId: string;
  dishId: string;
  restaurantId: string;
  rating: number;
  reviewText: string | null;
  createdAt: Date;
  updatedAt: Date;
  user?: { profile?: { fullName: string } | null } | null;
  dish?: { name: string } | null;
}) {
  return {
    id: row.id,
    userId: row.userId,
    orderId: row.orderId,
    dishId: row.dishId,
    dishName: row.dish?.name ?? null,
    restaurantId: row.restaurantId,
    reviewerName: row.user?.profile?.fullName || "Verified Customer",
    rating: row.rating,
    reviewText: row.reviewText,
    verifiedPurchase: true,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function formatRestaurantReview(row: {
  id: string;
  userId: string;
  orderId: string;
  restaurantId: string;
  overallRating: number;
  foodQuality: number;
  packaging: number;
  deliveryExperience: number;
  comment: string | null;
  createdAt: Date;
  updatedAt: Date;
  user?: { profile?: { fullName: string } | null } | null;
  restaurant?: { name: string } | null;
}) {
  return {
    id: row.id,
    userId: row.userId,
    orderId: row.orderId,
    restaurantId: row.restaurantId,
    restaurantName: row.restaurant?.name ?? null,
    reviewerName: row.user?.profile?.fullName || "Verified Customer",
    overallRating: row.overallRating,
    foodQuality: row.foodQuality,
    packaging: row.packaging,
    deliveryExperience: row.deliveryExperience,
    comment: row.comment,
    verifiedPurchase: true,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
