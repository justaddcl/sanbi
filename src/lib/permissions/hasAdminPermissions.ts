import { type OrganizationMembership } from "@lib/types";

/** Owners can do everything that admins can in their organization. */
export const hasAdminPermissions = ({
  permissionType,
}: Pick<OrganizationMembership, "permissionType">) =>
  permissionType === "admin" || permissionType === "owner";
