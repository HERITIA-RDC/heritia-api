import { BadRequestError } from "../../utils/errors.js";

export type ContributionStatus =
  | "DRAFT"
  | "SUBMITTED"
  | "UNDER_REVIEW"
  | "REVISION_REQUIRED"
  | "APPROVED"
  | "PUBLISHED"
  | "REJECTED"
  | "ARCHIVED";

export type ContributionAction =
  | "submit"
  | "start-review"
  | "request-revision"
  | "approve"
  | "reject"
  | "publish"
  | "unpublish"
  | "archive";

export type ContentPermission =
  | "content:write"
  | "content:review"
  | "content:publish"
  | "content:archive";

type Transition = {
  from: readonly ContributionStatus[];
  to: ContributionStatus;
  permission: ContentPermission;
  auditAction: string;
};

export const contributionTransitions: Readonly<Record<ContributionAction, Transition>> = {
  submit: { from: ["DRAFT", "REVISION_REQUIRED"], to: "SUBMITTED", permission: "content:write", auditAction: "SUBMIT" },
  "start-review": { from: ["SUBMITTED"], to: "UNDER_REVIEW", permission: "content:review", auditAction: "START_REVIEW" },
  "request-revision": { from: ["UNDER_REVIEW"], to: "REVISION_REQUIRED", permission: "content:review", auditAction: "REQUEST_CHANGES" },
  approve: { from: ["UNDER_REVIEW"], to: "APPROVED", permission: "content:review", auditAction: "APPROVE" },
  reject: { from: ["SUBMITTED", "UNDER_REVIEW"], to: "REJECTED", permission: "content:review", auditAction: "REJECT" },
  publish: { from: ["APPROVED"], to: "PUBLISHED", permission: "content:publish", auditAction: "PUBLISH" },
  unpublish: { from: ["PUBLISHED"], to: "APPROVED", permission: "content:publish", auditAction: "UNPUBLISH" },
  archive: {
    from: ["DRAFT", "SUBMITTED", "UNDER_REVIEW", "REVISION_REQUIRED", "APPROVED", "PUBLISHED", "REJECTED"],
    to: "ARCHIVED",
    permission: "content:archive",
    auditAction: "ARCHIVE",
  },
};

export const docsStatusByContribution: Readonly<Record<ContributionStatus, string>> = {
  DRAFT: "DRAFT",
  SUBMITTED: "SUBMITTED",
  UNDER_REVIEW: "IN_REVIEW",
  REVISION_REQUIRED: "CHANGES_REQUESTED",
  APPROVED: "APPROVED",
  PUBLISHED: "PUBLISHED",
  REJECTED: "REJECTED",
  ARCHIVED: "ARCHIVED",
};

export const contributionStatusByDocs: Readonly<Record<string, ContributionStatus>> = {
  DRAFT: "DRAFT",
  SUBMITTED: "SUBMITTED",
  IN_REVIEW: "UNDER_REVIEW",
  CHANGES_REQUESTED: "REVISION_REQUIRED",
  APPROVED: "APPROVED",
  SCHEDULED: "APPROVED",
  PUBLISHED: "PUBLISHED",
  REJECTED: "REJECTED",
  WITHDRAWN: "APPROVED",
  ARCHIVED: "ARCHIVED",
};

export function transitionFor(action: ContributionAction, currentStatus: ContributionStatus): Transition {
  const transition = contributionTransitions[action];
  if (!transition.from.includes(currentStatus)) {
    throw new BadRequestError(
      `Transition ${action} impossible depuis ${currentStatus}.`,
      "INVALID_STATUS_TRANSITION",
    );
  }
  return transition;
}

export function isContributionAction(value: string): value is ContributionAction {
  return Object.hasOwn(contributionTransitions, value);
}
