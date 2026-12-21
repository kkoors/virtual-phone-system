import type { FeatureFlag } from "../types";
import { IVR_DEFAULTS, TIME_CONDITION_DEFAULTS, VOICEMAIL_DEFAULTS } from "./carrier";

export type FieldConfig = {
  name: string;
  label: string;
  type?: string;
  value?: string;
  extra?: string;
};

export type PortalFeature = {
  id: string;
  path: string;
  label: string;
  title: string;
  kind?: string;
  planFlag?: FeatureFlag;
  nav: boolean;
  description: string;
};

export const PORTAL_FEATURES: PortalFeature[] = [
  { id: "overview", path: "/portal", label: "Overview", title: "Portal", nav: true, description: "Account summary and plan usage." },
  { id: "billing", path: "/portal/billing", label: "Billing", title: "Billing", nav: true, description: "Plans, subscription status, and invoices." },
  { id: "setup", path: "/portal/setup", label: "Carrier setup", title: "Carrier setup", nav: true, description: "Create the voip.ms reseller client." },
  { id: "numbers", path: "/portal/numbers", label: "Phone numbers", title: "Phone numbers", nav: true, description: "Search and order DIDs." },
  { id: "subaccounts", path: "/portal/subaccounts", label: "Subaccounts", title: "Subaccounts", nav: true, description: "SIP devices and caller ID." },
  { id: "routing", path: "/portal/routing", label: "Call routing", title: "Call routing", nav: true, description: "Route numbers to devices and features." },
  {
    id: "voicemail",
    path: "/portal/voicemail",
    label: "Voicemail",
    title: "Voicemail",
    kind: "voicemail",
    nav: true,
    description: "Voicemail boxes.",
  },
  {
    id: "forwarding",
    path: "/portal/forwarding",
    label: "Forwarding",
    title: "Forwarding",
    kind: "forwarding",
    planFlag: "allow_forwarding",
    nav: true,
    description: "Forward calls to another number.",
  },
  {
    id: "ivr",
    path: "/portal/ivr",
    label: "IVR menus",
    title: "IVR menus",
    kind: "ivr",
    planFlag: "allow_ivr",
    nav: true,
    description: "Phone menus.",
  },
  {
    id: "ring_groups",
    path: "/portal/ring-groups",
    label: "Ring groups",
    title: "Ring groups",
    kind: "ring_group",
    planFlag: "allow_ring_groups",
    nav: true,
    description: "Ring several destinations.",
  },
  {
    id: "schedules",
    path: "/portal/schedules",
    label: "Schedules",
    title: "Schedules",
    kind: "time_condition",
    planFlag: "allow_time_conditions",
    nav: true,
    description: "Open and closed hours.",
  },
  {
    id: "filters",
    path: "/portal/filters",
    label: "Caller ID filters",
    title: "Caller ID filters",
    kind: "callerid_filter",
    planFlag: "allow_callerid_filter",
    nav: true,
    description: "Route or block callers.",
  },
  { id: "calls", path: "/portal/calls", label: "Call history", title: "Call history", nav: true, description: "Recent call records." },
  { id: "recordings", path: "/portal/recordings", label: "Recordings", title: "Recordings", nav: true, description: "Recorded calls." },
  { id: "settings", path: "/portal/settings", label: "Settings", title: "Settings", nav: true, description: "Theme and display preferences." },
];

export const ADMIN_NAV = [
  { path: "/admin", label: "Overview" },
  { path: "/admin/plans", label: "Plans" },
  { path: "/admin/clients", label: "Clients" },
  { path: "/admin/setup", label: "Integrations" },
  { path: "/admin/settings", label: "Settings" },
];

export const MARKETING_FEATURES = [
  { title: "Numbers", body: "Search US and Canadian inventory, then order a DID when purchases are enabled." },
  { title: "Subaccounts", body: "Create SIP subaccounts for phones and softphones, with caller ID and call recording." },
  { title: "Routing", body: "Send a number to a subaccount, voicemail, forwarding, IVR, ring group, or schedule." },
  { title: "Voicemail", body: "Mailboxes with email delivery, timezone, and message options." },
  { title: "Menus and groups", body: "IVR choices and ring groups on plans that include them." },
  { title: "Billing", body: "Stripe subscriptions, invoice status, and operator-assigned plans with provisioning limits." },
];

export const FEATURE_FORMS: Record<string, FieldConfig[]> = {
  voicemail: [
    { name: "digits", label: "Mailbox digits", extra: "required" },
    { name: "name", label: "Name", extra: "required" },
    { name: "password", label: "PIN", type: "password", extra: "required" },
    { name: "email", label: "Email", type: "email" },
    { name: "timezone", label: "Timezone", value: VOICEMAIL_DEFAULTS.timezone },
  ],
  forwarding: [
    { name: "phone_number", label: "Destination number", type: "tel", extra: "required" },
    { name: "description", label: "Description", extra: "required" },
    { name: "callerid_override", label: "Caller ID override" },
  ],
  ivr: [
    { name: "name", label: "Name", extra: "required" },
    { name: "recording", label: "Recording ID from voip.ms", extra: "required" },
    { name: "choices", label: "Choices", value: "1=account:100001_desk", extra: "required" },
    { name: "timeout", label: "Timeout", type: "number", value: IVR_DEFAULTS.timeout },
  ],
  ring_group: [
    { name: "name", label: "Name", extra: "required" },
    { name: "members", label: "Members", value: "account:100001_desk", extra: "required" },
    { name: "voicemail", label: "Voicemail ID", value: "0" },
  ],
  time_condition: [
    { name: "name", label: "Name", extra: "required" },
    { name: "routing_match", label: "Route when open", extra: "required" },
    { name: "routing_nomatch", label: "Route when closed", extra: "required" },
    { name: "starthour", label: "Start hour", value: TIME_CONDITION_DEFAULTS.startHour },
    { name: "endhour", label: "End hour", value: TIME_CONDITION_DEFAULTS.endHour },
  ],
  callerid_filter: [
    { name: "callerid", label: "Caller ID", value: "0", extra: "required" },
    { name: "did", label: "DID or all", value: "all", extra: "required" },
    { name: "routing", label: "Route", value: "sys:hangup", extra: "required" },
    { name: "note", label: "Note" },
  ],
};

export const FEATURE_NOTES: Record<string, string> = {
  ivr: "IVR greetings use a recording already stored on the voip.ms account.",
  ring_group: "Members use voip.ms routing, separated by semicolons.",
  callerid_filter: "Use 0 for anonymous callers.",
};

export function featureByPath(path: string): PortalFeature | undefined {
  return PORTAL_FEATURES.find((feature) => feature.path === path);
}

export function configurableFeatures(): PortalFeature[] {
  return PORTAL_FEATURES.filter((feature) => feature.nav && feature.id !== "settings" && feature.id !== "overview");
}
