export const SUBACCOUNT_DEFAULTS = {
  protocol: 1,
  authType: 1,
  deviceType: 2,
  canadaRouting: 1,
  lockInternational: 1,
  internationalRoute: 1,
  musicOnHold: "default",
  allowedCodecs: "ulaw;g729",
  dtmfMode: "auto",
  nat: "yes",
} as const;

export const DID_ORDER_DEFAULTS = {
  routing: "none:",
  dialtime: 30,
  cnam: 0,
  billingType: 2,
} as const;

export const VOICEMAIL_DEFAULTS = {
  skipPassword: 1,
  attachMessage: "yes",
  deleteMessage: "no",
  sayTime: "yes",
  sayCallerId: "yes",
  playInstructions: "u",
  language: "en",
  timezone: "America/Chicago",
} as const;

export const IVR_DEFAULTS = {
  timeout: "5",
  language: "en",
  voicemailSetup: "0",
} as const;

export const TIME_CONDITION_DEFAULTS = {
  startHour: "8",
  startMinute: "0",
  endHour: "17",
  endMinute: "0",
  weekdayStart: "mon",
  weekdayEnd: "fri",
} as const;
