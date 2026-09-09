import { getApiBase } from "@/constants/api";

export function getPrivacyUrl(): string {
  return `${getApiBase()}/privacy`;
}

export function getTermsUrl(): string {
  return `${getApiBase()}/terms`;
}

export function getSupportUrl(): string {
  return `${getApiBase()}/support`;
}

export const SUPPORT_EMAIL = "support@martinez.dev";
