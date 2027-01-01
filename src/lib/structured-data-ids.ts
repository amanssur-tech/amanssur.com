export const LOCALIZED_STRUCTURED_DATA_IDS = {
  person: "ld-person",
  organization: "ld-organization",
  breadcrumb: "ld-breadcrumb",
  itemList: "ld-item-list",
  siteNavigation: "ld-site-navigation",
  page: "ld-page",
} as const;

export type LocalizedStructuredDataId =
  (typeof LOCALIZED_STRUCTURED_DATA_IDS)[keyof typeof LOCALIZED_STRUCTURED_DATA_IDS];

export const LOCALIZED_STRUCTURED_DATA_SCRIPT_ID = "localized-structured-data";
