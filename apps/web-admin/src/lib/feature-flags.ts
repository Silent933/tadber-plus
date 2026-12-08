export const featureFlags = {
  enableAuth: false,
  enableTenantBootstrap: false,
  enableSettingsUi: false,
  enableRbacGuards: false
} as const;

export type FeatureFlagName = keyof typeof featureFlags;
