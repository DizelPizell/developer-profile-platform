/**
 * The versions the cabinet shows and sends with an acceptance (ADR-0030). They equal
 * TERMS_VERSION and DISTRIBUTION_VERSION of backend/app/consent/service.py: another
 * value gets 409 for everyone, so a test compares them. A published text is never
 * edited; a change is a new file and a new version on both sides.
 */
export const TERMS_VERSION = "1";
export const DISTRIBUTION_VERSION = "1";
