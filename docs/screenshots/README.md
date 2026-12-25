# Twiggy Genie — Application Screenshots & Demo Captures

Real screenshots captured directly from a running local compiled Next.js instance (`next start`) and live `@modelcontextprotocol/inspector` CLI execution against `/mcp`.

## Capture Checklist & Previews

| Screenshot File | Screen / Flow Captured | Status | Preview |
| --- | --- | --- | --- |
| `01-genie-chat.png` | Main three-pane workspace showing signed-in profile sidebar (`Asha Rao`), Genie chat with formatted Markdown response, visible MCP tool activity timeline (`Searching restaurants` → `Getting menus` → `Adding items` → `Previewing order`), and live cart panel | Captured | ![Genie Chat](01-genie-chat.png) |
| `02-restaurant-discovery.png` | Dietary/allergen-filtered `Searching restaurants` & `Getting menus` results in chat | Captured | ![Restaurant Discovery](02-restaurant-discovery.png) |
| `03-menu-and-cart.png` | Right-hand live cart panel with dish food photography thumbnails, quantity controls, GST 5%, ₹40 delivery fee, nutrition summary, and ETA | Captured | ![Menu and Cart](03-menu-and-cart.png) |
| `04-order-preview-confirmation.png` | Separated `Order Preview`, `Current Checkout Status`, budget alert, and explicit `"Confirm via chat"` bar | Captured | ![Order Preview Confirmation](04-order-preview-confirmation.png) |
| `05-order-tracking-and-cancel.png` | `OrderTrackerModal` displaying status history, frozen checkout nutrition snapshot, receipt export, and irreversible Cancel Order confirmation dialog | Captured | ![Order Tracking and Cancel](05-order-tracking-and-cancel.png) |
| `06-mcp-inspector-tools.png` | Live output of `npx tsx scripts/verify-mcp-inspector.ts` proving unauthenticated rejection and full end-to-end execution across all 8 required MCP tools | Captured | ![MCP Inspector Tools](06-mcp-inspector-tools.png) |
