import type { PaymentsAction } from "../schemas/shared";

export type PaymentsActionCategory =
  | "checkouts"
  | "customers"
  | "subscriptions"
  | "discounts"
  | "transactions"
  | "licenses"
  | "credits"
  | "meters";

export type PaymentsCapabilityKey =
  | "portal"
  | "subscriptionManagement"
  | "discounts"
  | "transactions"
  | "licenses"
  | "credits"
  | "meters";

export interface PaymentsActionArgDef {
  name: string;
  label: string;
  type: "string" | "number" | "boolean" | "object" | "string[]";
  required?: boolean;
  description: string;
  placeholder?: string;
  enumValues?: readonly string[];
  defaultInline?: string;
}

export interface PaymentsActionOutputField {
  name: string;
  type: string;
  description: string;
  isArray?: boolean;
}

export interface PaymentsActionDefinition {
  action: PaymentsAction;
  category: PaymentsActionCategory;
  categoryLabel: string;
  label: string;
  description: string;
  helperName: string;
  capabilityKey?: PaymentsCapabilityKey;
  args: readonly PaymentsActionArgDef[];
  outputFields: readonly PaymentsActionOutputField[];
}

export const PAYMENTS_ACTION_DEFINITIONS: readonly PaymentsActionDefinition[] = [
  // ── Checkouts & Products ───────────────────────────────────────────────────
  {
    action: "create_checkout",
    category: "checkouts",
    categoryLabel: "Checkouts & Products",
    label: "Create Checkout",
    description: "Create a Creem checkout session for a product/plan.",
    helperName: "createCheckout",
    args: [
      { name: "productId", label: "Product ID", type: "string", required: true, description: "Creem product ID", placeholder: "prod_..." },
      { name: "customerId", label: "Customer ID", type: "string", description: "Existing Creem customer ID (use customerId or email)" },
      { name: "email", label: "Customer Email", type: "string", description: "Customer email for checkout prefill" },
      { name: "units", label: "Units", type: "number", description: "Quantity / seats to purchase", defaultInline: "1" },
      { name: "discountCode", label: "Discount Code", type: "string", description: "Optional promo/discount code" },
      { name: "successUrl", label: "Success URL", type: "string", description: "Redirect URL after checkout completion" },
      { name: "requestId", label: "Request ID", type: "string", description: "Idempotency key to prevent duplicate checkouts" },
      { name: "metadata", label: "Metadata", type: "object", description: "Key-value metadata attached to the checkout" },
    ],
    outputFields: [
      { name: "id", type: "string", description: "Checkout session ID" },
      { name: "checkoutUrl", type: "string", description: "Hosted checkout URL" },
      { name: "status", type: "string", description: "Checkout status" },
    ],
  },
  {
    action: "get_checkout",
    category: "checkouts",
    categoryLabel: "Checkouts & Products",
    label: "Get Checkout",
    description: "Retrieve a Creem checkout session by ID.",
    helperName: "getCheckout",
    args: [
      { name: "checkoutId", label: "Checkout ID", type: "string", required: true, description: "Checkout session ID" },
    ],
    outputFields: [
      { name: "id", type: "string", description: "Checkout session ID" },
      { name: "status", type: "string", description: "Checkout status" },
      { name: "checkoutUrl", type: "string", description: "Hosted checkout URL" },
      { name: "customer", type: "object", description: "Associated customer" },
      { name: "subscription", type: "object", description: "Associated subscription" },
    ],
  },
  {
    action: "list_products",
    category: "checkouts",
    categoryLabel: "Checkouts & Products",
    label: "List Products",
    description: "List products configured in Creem.",
    helperName: "listProducts",
    args: [
      { name: "page", label: "Page", type: "number", description: "Pagination page number", defaultInline: "1" },
      { name: "limit", label: "Limit", type: "number", description: "Items per page", defaultInline: "50" },
    ],
    outputFields: [
      { name: "items", type: "object[]", isArray: true, description: "List of Creem products" },
      { name: "pagination", type: "object", description: "Pagination metadata" },
    ],
  },

  // ── Customers & Billing Portal ─────────────────────────────────────────────
  {
    action: "create_portal",
    category: "customers",
    categoryLabel: "Customers & Portal",
    label: "Create Customer Portal",
    description: "Generate a billing portal link for a customer.",
    helperName: "createCustomerPortal",
    capabilityKey: "portal",
    args: [
      { name: "customerId", label: "Customer ID", type: "string", required: true, description: "Creem customer ID" },
    ],
    outputFields: [
      { name: "customerPortalLink", type: "string", description: "Self-serve customer portal URL" },
    ],
  },
  {
    action: "get_customer",
    category: "customers",
    categoryLabel: "Customers & Portal",
    label: "Get Customer",
    description: "Retrieve a Creem customer by ID or email.",
    helperName: "getCustomer",
    capabilityKey: "portal",
    args: [
      { name: "customerId", label: "Customer ID", type: "string", description: "Creem customer ID (specify customerId or email)" },
      { name: "email", label: "Email", type: "string", description: "Customer email address" },
    ],
    outputFields: [
      { name: "id", type: "string", description: "Creem customer ID" },
      { name: "email", type: "string", description: "Customer email" },
      { name: "name", type: "string", description: "Customer name" },
      { name: "country", type: "string", description: "ISO country code" },
    ],
  },
  {
    action: "create_customer",
    category: "customers",
    categoryLabel: "Customers & Portal",
    label: "Create Customer",
    description: "Create a customer record in Creem via REST API.",
    helperName: "createCustomer",
    capabilityKey: "portal",
    args: [
      { name: "email", label: "Email", type: "string", required: true, description: "Customer email address" },
      { name: "name", label: "Name", type: "string", description: "Customer display name" },
      { name: "country", label: "Country", type: "string", description: "ISO alpha-2 country code (e.g. US)" },
    ],
    outputFields: [
      { name: "id", type: "string", description: "Created customer ID" },
      { name: "email", type: "string", description: "Customer email" },
      { name: "name", type: "string", description: "Customer name" },
    ],
  },

  // ── Subscriptions ──────────────────────────────────────────────────────────
  {
    action: "get_subscription",
    category: "subscriptions",
    categoryLabel: "Subscriptions",
    label: "Get Subscription",
    description: "Retrieve a subscription by ID.",
    helperName: "getSubscription",
    capabilityKey: "subscriptionManagement",
    args: [
      { name: "subscriptionId", label: "Subscription ID", type: "string", required: true, description: "Creem subscription ID" },
    ],
    outputFields: [
      { name: "id", type: "string", description: "Subscription ID" },
      { name: "status", type: "string", description: "Subscription status" },
      { name: "product", type: "object", description: "Associated product" },
      { name: "currentPeriodEndDate", type: "string", description: "Current period end timestamp" },
    ],
  },
  {
    action: "upgrade_subscription",
    category: "subscriptions",
    categoryLabel: "Subscriptions",
    label: "Upgrade Subscription",
    description: "Upgrade or switch a subscription to another product.",
    helperName: "upgradeSubscription",
    capabilityKey: "subscriptionManagement",
    args: [
      { name: "subscriptionId", label: "Subscription ID", type: "string", required: true, description: "Creem subscription ID" },
      { name: "productId", label: "Target Product ID", type: "string", required: true, description: "New Creem product ID" },
      {
        name: "updateBehavior",
        label: "Proration Behavior",
        type: "string",
        description: "Proration handling mode",
        enumValues: ["proration-charge-immediately", "proration-charge", "proration-none"],
      },
    ],
    outputFields: [
      { name: "id", type: "string", description: "Subscription ID" },
      { name: "status", type: "string", description: "Updated subscription status" },
      { name: "product", type: "object", description: "Upgraded product" },
    ],
  },
  {
    action: "update_subscription",
    category: "subscriptions",
    categoryLabel: "Subscriptions",
    label: "Update Subscription",
    description: "Update subscription items/units.",
    helperName: "updateSubscription",
    capabilityKey: "subscriptionManagement",
    args: [
      { name: "subscriptionId", label: "Subscription ID", type: "string", required: true, description: "Creem subscription ID" },
      { name: "items", label: "Items", type: "object", description: "Subscription items array ([{ id, productId, units }])" },
      {
        name: "updateBehavior",
        label: "Proration Behavior",
        type: "string",
        description: "Proration handling mode",
        enumValues: ["proration-charge-immediately", "proration-charge", "proration-none"],
      },
    ],
    outputFields: [
      { name: "id", type: "string", description: "Subscription ID" },
      { name: "status", type: "string", description: "Updated subscription status" },
      { name: "items", type: "object[]", isArray: true, description: "Updated subscription items" },
    ],
  },
  {
    action: "cancel_subscription",
    category: "subscriptions",
    categoryLabel: "Subscriptions",
    label: "Cancel Subscription",
    description: "Cancel a subscription immediately or at period end.",
    helperName: "cancelSubscription",
    capabilityKey: "subscriptionManagement",
    args: [
      { name: "subscriptionId", label: "Subscription ID", type: "string", required: true, description: "Creem subscription ID" },
      {
        name: "mode",
        label: "Cancel Mode",
        type: "string",
        description: "Immediate or scheduled at period end",
        enumValues: ["scheduled", "immediate"],
        defaultInline: "scheduled",
      },
    ],
    outputFields: [
      { name: "id", type: "string", description: "Subscription ID" },
      { name: "status", type: "string", description: "Updated status (canceled or scheduled_cancel)" },
      { name: "canceledAt", type: "string", description: "Cancellation timestamp" },
    ],
  },
  {
    action: "pause_subscription",
    category: "subscriptions",
    categoryLabel: "Subscriptions",
    label: "Pause Subscription",
    description: "Pause an active subscription.",
    helperName: "pauseSubscription",
    capabilityKey: "subscriptionManagement",
    args: [
      { name: "subscriptionId", label: "Subscription ID", type: "string", required: true, description: "Creem subscription ID" },
    ],
    outputFields: [
      { name: "id", type: "string", description: "Subscription ID" },
      { name: "status", type: "string", description: "Paused subscription status" },
    ],
  },
  {
    action: "resume_subscription",
    category: "subscriptions",
    categoryLabel: "Subscriptions",
    label: "Resume Subscription",
    description: "Resume a paused subscription.",
    helperName: "resumeSubscription",
    capabilityKey: "subscriptionManagement",
    args: [
      { name: "subscriptionId", label: "Subscription ID", type: "string", required: true, description: "Creem subscription ID" },
    ],
    outputFields: [
      { name: "id", type: "string", description: "Subscription ID" },
      { name: "status", type: "string", description: "Resumed subscription status" },
    ],
  },

  // ── Discounts ──────────────────────────────────────────────────────────────
  {
    action: "get_discount",
    category: "discounts",
    categoryLabel: "Discounts",
    label: "Get / Validate Discount",
    description: "Retrieve a discount by promo code or discount ID.",
    helperName: "getDiscount",
    capabilityKey: "discounts",
    args: [
      { name: "discountCode", label: "Discount Code", type: "string", description: "Promo code (specify discountCode or discountId)" },
      { name: "discountId", label: "Discount ID", type: "string", description: "Creem discount ID" },
    ],
    outputFields: [
      { name: "id", type: "string", description: "Discount ID" },
      { name: "code", type: "string", description: "Discount promo code" },
      { name: "status", type: "string", description: "Discount status" },
      { name: "type", type: "string", description: "percentage or fixed" },
      { name: "percentage", type: "number", description: "Percentage off" },
      { name: "amount", type: "number", description: "Fixed amount off (cents)" },
    ],
  },
  {
    action: "create_discount",
    category: "discounts",
    categoryLabel: "Discounts",
    label: "Create Discount",
    description: "Create a new discount/promo code in Creem.",
    helperName: "createDiscount",
    capabilityKey: "discounts",
    args: [
      { name: "name", label: "Name", type: "string", required: true, description: "Display name of the discount" },
      { name: "type", label: "Discount Type", type: "string", required: true, description: "percentage or fixed", enumValues: ["percentage", "fixed"], defaultInline: "percentage" },
      { name: "duration", label: "Duration", type: "string", required: true, description: "forever, once, or repeating", enumValues: ["once", "forever", "repeating"], defaultInline: "once" },
      { name: "code", label: "Promo Code", type: "string", description: "Optional custom promo code" },
      { name: "percentage", label: "Percentage", type: "number", description: "Percentage off (for percentage type)" },
      { name: "amount", label: "Amount (cents)", type: "number", description: "Fixed amount in cents (for fixed type)" },
      { name: "currency", label: "Currency", type: "string", description: "ISO currency (for fixed type, e.g. USD)" },
      { name: "durationInMonths", label: "Duration Months", type: "number", description: "Months (for repeating duration)" },
      { name: "maxRedemptions", label: "Max Redemptions", type: "number", description: "Maximum redemptions allowed" },
      { name: "appliesToProducts", label: "Applies To Products", type: "string[]", description: "Product IDs this discount applies to" },
    ],
    outputFields: [
      { name: "id", type: "string", description: "Created discount ID" },
      { name: "code", type: "string", description: "Generated or custom promo code" },
      { name: "status", type: "string", description: "Discount status" },
    ],
  },
  {
    action: "delete_discount",
    category: "discounts",
    categoryLabel: "Discounts",
    label: "Delete Discount",
    description: "Delete/deactivate a Creem discount by ID.",
    helperName: "deleteDiscount",
    capabilityKey: "discounts",
    args: [
      { name: "discountId", label: "Discount ID", type: "string", required: true, description: "Creem discount ID" },
    ],
    outputFields: [
      { name: "id", type: "string", description: "Deleted discount ID" },
      { name: "status", type: "string", description: "Updated discount status" },
    ],
  },

  // ── Transactions ───────────────────────────────────────────────────────────
  {
    action: "list_transactions",
    category: "transactions",
    categoryLabel: "Transactions",
    label: "List Transactions",
    description: "List customer payments/transactions.",
    helperName: "listTransactions",
    capabilityKey: "transactions",
    args: [
      { name: "customerId", label: "Customer ID", type: "string", description: "Filter by Creem customer ID" },
      { name: "productId", label: "Product ID", type: "string", description: "Filter by Creem product ID" },
      { name: "orderId", label: "Order ID", type: "string", description: "Filter by Creem order ID" },
      { name: "page", label: "Page", type: "number", description: "Page number", defaultInline: "1" },
      { name: "limit", label: "Limit", type: "number", description: "Items per page", defaultInline: "25" },
    ],
    outputFields: [
      { name: "items", type: "object[]", isArray: true, description: "List of transactions" },
      { name: "pagination", type: "object", description: "Pagination details" },
    ],
  },

  // ── Licenses ───────────────────────────────────────────────────────────────
  {
    action: "activate_license",
    category: "licenses",
    categoryLabel: "Licenses",
    label: "Activate License",
    description: "Activate a software license key for an instance.",
    helperName: "activateLicense",
    capabilityKey: "licenses",
    args: [
      { name: "key", label: "License Key", type: "string", required: true, description: "License key to activate" },
      { name: "instanceName", label: "Instance Name", type: "string", required: true, description: "Device or instance name" },
    ],
    outputFields: [
      { name: "id", type: "string", description: "License ID" },
      { name: "status", type: "string", description: "License status" },
      { name: "instance", type: "object", description: "Activated license instance (includes id)" },
      { name: "activation", type: "number", description: "Current activation count" },
      { name: "activationLimit", type: "number", description: "Maximum activation limit" },
    ],
  },
  {
    action: "validate_license",
    category: "licenses",
    categoryLabel: "Licenses",
    label: "Validate License",
    description: "Validate an activated license key & instance ID.",
    helperName: "validateLicense",
    capabilityKey: "licenses",
    args: [
      { name: "key", label: "License Key", type: "string", required: true, description: "License key to validate" },
      { name: "instanceId", label: "Instance ID", type: "string", required: true, description: "Activated license instance ID" },
    ],
    outputFields: [
      { name: "id", type: "string", description: "License ID" },
      { name: "status", type: "string", description: "License status (active/inactive/expired)" },
      { name: "instance", type: "object", description: "Validated instance details" },
      { name: "expiresAt", type: "string", description: "Expiration date if any" },
    ],
  },
  {
    action: "deactivate_license",
    category: "licenses",
    categoryLabel: "Licenses",
    label: "Deactivate License",
    description: "Deactivate a license instance.",
    helperName: "deactivateLicense",
    capabilityKey: "licenses",
    args: [
      { name: "key", label: "License Key", type: "string", required: true, description: "License key" },
      { name: "instanceId", label: "Instance ID", type: "string", required: true, description: "Instance ID to deactivate" },
    ],
    outputFields: [
      { name: "id", type: "string", description: "License ID" },
      { name: "status", type: "string", description: "License status" },
      { name: "activation", type: "number", description: "Remaining activation count" },
    ],
  },

  // ── Credits ────────────────────────────────────────────────────────────────
  {
    action: "create_credit_account",
    category: "credits",
    categoryLabel: "Credits",
    label: "Create Credit Account",
    description: "Create a prepaid credit wallet for a customer.",
    helperName: "createCreemCreditAccount",
    capabilityKey: "credits",
    args: [
      { name: "customerId", label: "Customer ID", type: "string", required: true, description: "Creem customer ID" },
      { name: "name", label: "Account Name", type: "string", description: "Wallet label", defaultInline: "credits" },
      { name: "unitLabel", label: "Unit Label", type: "string", description: "Credit unit label", defaultInline: "credits" },
    ],
    outputFields: [
      { name: "id", type: "string", description: "Credit account ID" },
      { name: "balance", type: "number", description: "Initial balance" },
      { name: "unit_label", type: "string", description: "Unit label" },
    ],
  },
  {
    action: "get_credit_balance",
    category: "credits",
    categoryLabel: "Credits",
    label: "Get Credit Balance",
    description: "Fetch the current credit balance for an account.",
    helperName: "getCreemCreditAccount",
    capabilityKey: "credits",
    args: [
      { name: "accountId", label: "Account ID", type: "string", required: true, description: "Credit account ID" },
    ],
    outputFields: [
      { name: "id", type: "string", description: "Credit account ID" },
      { name: "balance", type: "number", description: "Current balance" },
      { name: "unit_label", type: "string", description: "Unit label" },
    ],
  },
  {
    action: "credit_account",
    category: "credits",
    categoryLabel: "Credits",
    label: "Grant / Credit Account",
    description: "Add credits to a customer's credit account.",
    helperName: "creditCreemAccount",
    capabilityKey: "credits",
    args: [
      { name: "accountId", label: "Account ID", type: "string", required: true, description: "Credit account ID" },
      { name: "amount", label: "Amount", type: "number", required: true, description: "Credits to grant" },
      { name: "reference", label: "Reference", type: "string", description: "Idempotency / audit reference" },
    ],
    outputFields: [
      { name: "id", type: "string", description: "Credit account ID" },
      { name: "balance", type: "number", description: "Updated credit balance" },
    ],
  },
  {
    action: "debit_account",
    category: "credits",
    categoryLabel: "Credits",
    label: "Consume / Debit Account",
    description: "Deduct credits from a customer's credit account.",
    helperName: "debitCreemAccount",
    capabilityKey: "credits",
    args: [
      { name: "accountId", label: "Account ID", type: "string", required: true, description: "Credit account ID" },
      { name: "amount", label: "Amount", type: "number", required: true, description: "Credits to deduct" },
      { name: "reference", label: "Reference", type: "string", description: "Idempotency / audit reference" },
    ],
    outputFields: [
      { name: "id", type: "string", description: "Credit account ID" },
      { name: "balance", type: "number", description: "Remaining credit balance" },
    ],
  },

  // ── Meters ─────────────────────────────────────────────────────────────────
  {
    action: "create_meter",
    category: "meters",
    categoryLabel: "Meters",
    label: "Create Meter",
    description: "Create a usage-based billing meter in Creem.",
    helperName: "createCreemMeter",
    capabilityKey: "meters",
    args: [
      { name: "name", label: "Meter Name", type: "string", required: true, description: "Human-readable meter name" },
      { name: "eventName", label: "Event Name", type: "string", required: true, description: "Event identifier to aggregate" },
      { name: "aggregation", label: "Aggregation", type: "string", description: "count, sum, or max", enumValues: ["count", "sum", "max"], defaultInline: "count" },
      { name: "unitLabel", label: "Unit Label", type: "string", description: "Unit label", defaultInline: "units" },
    ],
    outputFields: [
      { name: "id", type: "string", description: "Created meter ID" },
      { name: "event_name", type: "string", description: "Meter event name" },
    ],
  },
  {
    action: "record_meter_event",
    category: "meters",
    categoryLabel: "Meters",
    label: "Record Meter Event",
    description: "Report a usage meter event for a customer.",
    helperName: "recordCreemMeterEvent",
    capabilityKey: "meters",
    args: [
      { name: "eventName", label: "Event Name", type: "string", required: true, description: "Meter event name" },
      { name: "customerId", label: "Customer ID", type: "string", required: true, description: "Creem customer ID" },
      { name: "value", label: "Value", type: "number", description: "Usage amount", defaultInline: "1" },
      { name: "idempotencyKey", label: "Idempotency Key", type: "string", description: "Unique key to prevent double counting" },
      { name: "metadata", label: "Metadata", type: "object", description: "Optional event metadata" },
    ],
    outputFields: [
      { name: "ok", type: "boolean", description: "Whether event was recorded" },
      { name: "id", type: "string", description: "Recorded event ID" },
    ],
  },
];

export const PAYMENTS_ACTION_MAP: Record<PaymentsAction, PaymentsActionDefinition> =
  Object.fromEntries(
    PAYMENTS_ACTION_DEFINITIONS.map((def) => [def.action, def]),
  ) as Record<PaymentsAction, PaymentsActionDefinition>;

export function getPaymentsActionDefinition(
  action?: PaymentsAction | string,
): PaymentsActionDefinition | undefined {
  if (!action) return undefined;
  return PAYMENTS_ACTION_MAP[action as PaymentsAction];
}
