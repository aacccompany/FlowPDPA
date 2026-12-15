import { apiRequest } from './client'
import { API_ENDPOINTS } from './endpoints'
import type {
  ArchivePolicyResult,
  ChangeRequestStatus,
  PolicyActivityLog,
  PolicyChangeRequest,
  PolicyChangeRequestCreate,
  PolicyQuestionnaire,
  PolicySummary,
  SavedPolicy,
} from './policyTypes'

export const policiesApi = {
  list: () => apiRequest<SavedPolicy[]>(API_ENDPOINTS.policies.root, { cache: false }),
  listSummary: () =>
    apiRequest<PolicySummary[]>(`${API_ENDPOINTS.policies.root}?summary=true`, { cache: false }),
  get: (id: string) => apiRequest<SavedPolicy>(API_ENDPOINTS.policies.byId(id), { cache: false }),
  refreshExports: (id: string) =>
    apiRequest<SavedPolicy>(API_ENDPOINTS.policies.refreshExports(id), {
      method: 'POST',
      timeout: 120000,
    }),
  acceptTerms: (policyType: PolicyQuestionnaire['policyType']) =>
    apiRequest<{ acceptedAt: string; termsVersion: string; privacyPolicyVersion: string }>(
      API_ENDPOINTS.policies.termsAcceptance,
      { method: 'POST', body: { policyType } },
    ),
  acceptCompanyAuthority: (policyType: PolicyQuestionnaire['policyType']) =>
    apiRequest<{ acceptedAt: string; declarationVersion: string }>(
      API_ENDPOINTS.policies.companyAuthorityAcceptance,
      { method: 'POST', body: { policyType } },
    ),
  acceptPersonalDeclaration: (policyType: PolicyQuestionnaire['policyType']) =>
    apiRequest<{ acceptedAt: string; declarationVersion: string }>(
      API_ENDPOINTS.policies.personalDeclarationAcceptance,
      { method: 'POST', body: { policyType } },
    ),
  create: (data: PolicyQuestionnaire) => apiRequest<SavedPolicy>(API_ENDPOINTS.policies.root, { method: 'POST', body: data, timeout: 120000 }),
  regenerate: (id: string, data: PolicyQuestionnaire) =>
    apiRequest<SavedPolicy>(API_ENDPOINTS.policies.byId(id), { method: 'PUT', body: data, timeout: 120000 }),
  archive: (id: string) => apiRequest<ArchivePolicyResult>(API_ENDPOINTS.policies.byId(id), { method: 'DELETE' }),
  createChangeRequest: (policyId: string, data: PolicyChangeRequestCreate) =>
    apiRequest<PolicyChangeRequest>(API_ENDPOINTS.policies.changeRequests(policyId), { method: 'POST', body: data }),
  listChangeRequests: (policyId: string, status?: ChangeRequestStatus) => {
    const query = status ? `?status=${encodeURIComponent(status)}` : ''
    return apiRequest<PolicyChangeRequest[]>(`${API_ENDPOINTS.policies.changeRequests(policyId)}${query}`, { cache: false })
  },
  getChangeRequest: (policyId: string, requestId: string) =>
    apiRequest<PolicyChangeRequest>(API_ENDPOINTS.policies.changeRequest(policyId, requestId)),
  listActivityLogs: (policyId: string) =>
    apiRequest<PolicyActivityLog[]>(API_ENDPOINTS.policies.activityLogs(policyId)),
  listAllActivityLogs: () =>
    apiRequest<Array<PolicyActivityLog & { policyName: string; policySlug: string }>>(
      API_ENDPOINTS.policies.allActivityLogs,
      { cache: false },
    ),
  recordPublicConsent: (slug: string) =>
    apiRequest<{ id: string; consentedAt: string }>(API_ENDPOINTS.policies.publicConsent(slug), {
      method: 'POST', body: { consentVersion: 'v1' }, authenticated: false,
    }),
  recordPublicAcknowledgement: (slug: string) =>
    apiRequest<{ id: string; acknowledgedAt: string }>(API_ENDPOINTS.policies.publicAcknowledgement(slug), {
      method: 'POST', body: { acknowledgementVersion: 'v1' }, authenticated: false,
    }),
  recordPublicAcknowledgementDismissal: (
    slug: string,
    reason: 'close_button' | 'continue_without_acknowledgement',
  ) => apiRequest<{ id: string; dismissedAt: string }>(
    API_ENDPOINTS.policies.publicAcknowledgementDismissal(slug), {
      method: 'POST',
      body: { acknowledgementVersion: 'v1', reason },
      authenticated: false,
    },
  ),
  // Compatibility aliases for current callers.
  update: (id: string, data: PolicyQuestionnaire) => policiesApi.regenerate(id, data),
  delete: (id: string) => policiesApi.archive(id),
}
