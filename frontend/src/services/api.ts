import { toUploadableFile } from '../utils/iphonePhotos';
import { superAdminToken } from '../utils/superAdminSession';
import type { SignUpSource } from '../utils/signUpSource';

const API_BASE = import.meta.env.VITE_API_URL
  ? `${import.meta.env.VITE_API_URL.replace(/\/$/, '')}/api`
  : '/api';

export class ApiError extends Error {
  constructor(public status: number, message: string, public payload?: Record<string, unknown>) {
    super(message);
    this.name = 'ApiError';
  }
}

async function handleResponse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new ApiError(response.status, data.error?.message || data.message || 'An error occurred', data);
  }
  return response.json();
}

function getAuthHeaders(): HeadersInit {
  const token = localStorage.getItem('admin-auth');
  if (token) {
    try {
      const parsed = JSON.parse(token);
      if (parsed.state?.token) {
        return { Authorization: `Bearer ${parsed.state.token}` };
      }
    } catch {
      // ignore
    }
  }
  return {};
}

// Admin API
export const adminApi = {
  // Auth
  login: async (password: string) => {
    const res = await fetch(`${API_BASE}/admin/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    });
    return handleResponse<{ success: boolean; token: string }>(res);
  },

  // Dashboard
  getDashboardStats: async () => {
    const res = await fetch(`${API_BASE}/admin/dashboard/stats`, {
      headers: getAuthHeaders(),
    });
    return handleResponse<DashboardStats>(res);
  },

  // Projects
  getProjects: async () => {
    const res = await fetch(`${API_BASE}/admin/projects`, {
      headers: getAuthHeaders(),
    });
    return handleResponse<Project[]>(res);
  },

  getProject: async (id: string) => {
    const res = await fetch(`${API_BASE}/admin/projects/${id}`, {
      headers: getAuthHeaders(),
    });
    return handleResponse<ProjectDetail>(res);
  },

  createProject: async (data: CreateProjectData) => {
    const res = await fetch(`${API_BASE}/admin/projects`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
      body: JSON.stringify(data),
    });
    return handleResponse<ProjectDetail>(res);
  },

  updateProject: async (id: string, data: Partial<CreateProjectData>) => {
    const res = await fetch(`${API_BASE}/admin/projects/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
      body: JSON.stringify(data),
    });
    return handleResponse<ProjectDetail>(res);
  },

  deleteProject: async (id: string) => {
    const res = await fetch(`${API_BASE}/admin/projects/${id}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
    });
    return handleResponse<{ success: boolean }>(res);
  },

  // Country Limits
  getCountryLimits: async (projectId: string) => {
    const res = await fetch(`${API_BASE}/admin/projects/${projectId}/country-limits`, {
      headers: getAuthHeaders(),
    });
    return handleResponse<CountryLimit[]>(res);
  },

  setCountryLimit: async (projectId: string, data: { country: string; maxReimbursementAmount: number; greenTravel?: boolean }) => {
    const res = await fetch(`${API_BASE}/admin/projects/${projectId}/country-limits`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
      body: JSON.stringify(data),
    });
    return handleResponse<CountryLimit>(res);
  },

  getParticipantCountries: async (projectId: string) => {
    const res = await fetch(`${API_BASE}/admin/projects/${projectId}/participant-countries`, {
      headers: getAuthHeaders(),
    });
    return handleResponse<string[]>(res);
  },

  autoPopulateCountryLimits: async (projectId: string, defaultAmount: number = 0) => {
    const res = await fetch(`${API_BASE}/admin/projects/${projectId}/country-limits/auto-populate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
      body: JSON.stringify({ defaultAmount }),
    });
    return handleResponse<{ message: string; created: CountryLimit[]; totalCountries: number }>(res);
  },

  checkMissingCountryLimits: async (projectId: string) => {
    const res = await fetch(`${API_BASE}/admin/projects/${projectId}/country-limits/check-missing`, {
      headers: getAuthHeaders(),
    });
    return handleResponse<{
      hasMissingCountries: boolean;
      missingCountries: string[];
      totalParticipantCountries: number;
      totalExistingLimits: number;
    }>(res);
  },

  deleteCountryLimit: async (projectId: string, country: string) => {
    const res = await fetch(`${API_BASE}/admin/projects/${projectId}/country-limits/${encodeURIComponent(country)}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
    });
    return handleResponse<{ success: boolean }>(res);
  },

  // Participants
  getParticipants: async (filters?: { projectId?: string; status?: string }) => {
    const params = new URLSearchParams();
    if (filters?.projectId) params.set('projectId', filters.projectId);
    if (filters?.status) params.set('status', filters.status);

    const res = await fetch(`${API_BASE}/admin/participants?${params}`, {
      headers: getAuthHeaders(),
    });
    return handleResponse<Participant[]>(res);
  },

  createParticipant: async (data: {
    projectId: string;
    firstName: string;
    lastName: string;
    email: string;
    country: string;
  }) => {
    const res = await fetch(`${API_BASE}/admin/participants`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
      body: JSON.stringify(data),
    });
    return handleResponse<Participant>(res);
  },

  getParticipant: async (id: string) => {
    const res = await fetch(`${API_BASE}/admin/participants/${id}`, {
      headers: getAuthHeaders(),
    });
    return handleResponse<ParticipantDetail>(res);
  },

  updateParticipant: async (id: string, data: Partial<UpdateParticipantData>) => {
    const res = await fetch(`${API_BASE}/admin/participants/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
      body: JSON.stringify(data),
    });
    return handleResponse<Participant>(res);
  },

  deleteParticipant: async (id: string) => {
    const res = await fetch(`${API_BASE}/admin/participants/${id}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
    });
    return handleResponse<{ success: boolean }>(res);
  },

  previewImport: async (file: File) => {
    const formData = new FormData();
    formData.append('file', file);

    const res = await fetch(`${API_BASE}/admin/participants/preview-import`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: formData,
    });
    return handleResponse<ImportPreview>(res);
  },

  importParticipants: async (projectId: string, file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('projectId', projectId);

    const res = await fetch(`${API_BASE}/admin/participants/import`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: formData,
    });
    return handleResponse<ImportResult>(res);
  },

  sendMagicLink: async (participantId: string) => {
    const res = await fetch(`${API_BASE}/admin/participants/${participantId}/send-magic-link`, {
      method: 'POST',
      headers: getAuthHeaders(),
    });
    return handleResponse<{ success: boolean }>(res);
  },

  sendMagicLinksBulk: async (participantIds: string[]) => {
    const res = await fetch(`${API_BASE}/admin/participants/send-magic-links-bulk`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
      body: JSON.stringify({ participantIds }),
    });
    return handleResponse<{ results: { id: string; success: boolean }[] }>(res);
  },

  approveParticipant: async (id: string, data?: { amountToReimburse?: number; adminNotes?: string }) => {
    const res = await fetch(`${API_BASE}/admin/participants/${id}/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
      body: JSON.stringify(data || {}),
    });
    return handleResponse<{ success: boolean }>(res);
  },

  markAiCheckOk: async (id: string) => {
    const res = await fetch(`${API_BASE}/admin/participants/${id}/mark-ai-check-ok`, {
      method: 'POST',
      headers: getAuthHeaders(),
    });
    return handleResponse<{ success: boolean }>(res);
  },

  markPaid: async (id: string) => {
    const res = await fetch(`${API_BASE}/admin/participants/${id}/mark-paid`, {
      method: 'POST',
      headers: getAuthHeaders(),
    });
    return handleResponse<{ success: boolean }>(res);
  },

  recalculateSummary: async (id: string) => {
    const res = await fetch(`${API_BASE}/admin/participants/${id}/recalculate`, {
      method: 'POST',
      headers: getAuthHeaders(),
    });
    return handleResponse<{ success: boolean; summary: ReimbursementSummary }>(res);
  },

  // Travel Items (Admin)
  createTravelItem: async (participantId: string, data: CreateTravelItemData) => {
    const res = await fetch(`${API_BASE}/admin/participants/${participantId}/travel-items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
      body: JSON.stringify(data),
    });
    return handleResponse<TravelItem>(res);
  },

  updateTravelItem: async (participantId: string, itemId: string, data: Partial<CreateTravelItemData>) => {
    const res = await fetch(`${API_BASE}/admin/participants/${participantId}/travel-items/${itemId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
      body: JSON.stringify(data),
    });
    return handleResponse<TravelItem>(res);
  },

  deleteTravelItem: async (participantId: string, itemId: string) => {
    const res = await fetch(`${API_BASE}/admin/participants/${participantId}/travel-items/${itemId}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
    });
    return handleResponse<{ success: boolean }>(res);
  },

  // Documents (Admin)
  getDocumentUrl: async (participantId: string, documentId: string) => {
    const res = await fetch(`${API_BASE}/admin/participants/${participantId}/documents/${documentId}/url`, {
      headers: getAuthHeaders(),
    });
    return handleResponse<{ url: string }>(res);
  },

  deleteDocument: async (participantId: string, documentId: string) => {
    const res = await fetch(`${API_BASE}/admin/participants/${participantId}/documents/${documentId}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
    });
    return handleResponse<{ success: boolean }>(res);
  },

  // Export
  exportProjectCsv: (projectId: string) => {
    window.open(`${API_BASE}/admin/projects/${projectId}/export/csv`, '_blank');
  },
};

// Participant API
export const participantApi = {
  authenticate: async (token: string) => {
    const res = await fetch(`${API_BASE}/participant/auth?token=${token}`);
    return handleResponse<ParticipantAuthResponse>(res);
  },

  uploadDocument: async (
    token: string,
    file: File,
    documentType?: 'HOTEL_INVOICE' | 'MEAL_RECEIPT' | 'FLIGHT_BOARDING_PASS' | 'AIRLINE_DECLARATION',
    /** Attach a boarding pass / airline declaration to this flight straight away */
    travelItemId?: string
  ) => {
    const formData = new FormData();
    formData.append('file', await toUploadableFile(file)); // an iPhone photo (HEIC) goes up as JPEG
    // Receipts for the green-travel extra are stored as such and never treated as tickets;
    // a boarding pass or airline declaration keeps the type the participant gave it
    if (documentType) formData.append('documentType', documentType);
    if (travelItemId) formData.append('travelItemId', travelItemId);

    const res = await fetch(`${API_BASE}/participant/documents?token=${token}`, {
      method: 'POST',
      body: formData,
    });
    return handleResponse<DocumentUploadResponse>(res);
  },

  deleteDocument: async (token: string, documentId: string) => {
    const res = await fetch(`${API_BASE}/participant/documents/${documentId}?token=${token}`, {
      method: 'DELETE',
    });
    return handleResponse<{ success: boolean }>(res);
  },

  // Correct a mis-detected document type (e.g. a hotel invoice detected as "Other")
  updateDocumentType: async (token: string, documentId: string, documentType: DocumentType) => {
    const res = await fetch(`${API_BASE}/participant/documents/${documentId}?token=${token}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ documentType }),
    });
    return handleResponse<Document>(res);
  },

  getDocumentUrl: async (token: string, documentId: string) => {
    const res = await fetch(`${API_BASE}/participant/documents/${documentId}/url?token=${token}`);
    return handleResponse<{ url: string }>(res);
  },

  updateTravelItem: async (token: string, itemId: string, data: Partial<CreateTravelItemData>) => {
    const res = await fetch(`${API_BASE}/participant/travel-items/${itemId}?token=${token}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return handleResponse<TravelItem>(res);
  },

  deleteTravelItem: async (token: string, itemId: string, deleteDocuments = false) => {
    const params = new URLSearchParams({ token });
    if (deleteDocuments) params.set('deleteDocuments', 'true');
    const res = await fetch(`${API_BASE}/participant/travel-items/${itemId}?${params}`, {
      method: 'DELETE',
    });
    return handleResponse<{ success: boolean; deletedDocuments?: number }>(res);
  },

  toggleTravelItemChecked: async (token: string, itemId: string) => {
    const res = await fetch(`${API_BASE}/participant/travel-items/${itemId}/toggle-checked?token=${token}`, {
      method: 'PATCH',
    });
    return handleResponse<TravelItem>(res);
  },

  // No euros from the browser: the server converts an amount in another currency itself
  createTravelItem: async (token: string, data: Omit<CreateTravelItemData, 'amountEur'> & { documentId?: string }) => {
    const res = await fetch(`${API_BASE}/participant/travel-items?token=${token}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return handleResponse<TravelItem>(res);
  },

  updateBankDetails: async (token: string, data: BankDetails) => {
    const res = await fetch(`${API_BASE}/participant/bank-details?token=${token}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return handleResponse<BankDetails>(res);
  },

  updateNote: async (token: string, note: string) => {
    const res = await fetch(`${API_BASE}/participant/note?token=${token}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ note }),
    });
    return handleResponse<{ participantNote: string }>(res);
  },

  createDeclaration: async (token: string, data: CreateDeclarationData) => {
    const res = await fetch(`${API_BASE}/participant/declarations?token=${token}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return handleResponse<Declaration>(res);
  },

  deleteDeclaration: async (token: string, declarationId: string) => {
    const res = await fetch(`${API_BASE}/participant/declarations/${declarationId}?token=${token}`, {
      method: 'DELETE',
    });
    return handleResponse<{ success: boolean }>(res);
  },

  /** Practice project only: puts the sample tickets in the file of the participant the organiser plays */
  addSampleTickets: async (token: string) => {
    const res = await fetch(`${API_BASE}/participant/practice/sample-tickets?token=${token}`, { method: 'POST' });
    return handleResponse<{ documents: Document[]; added: number }>(res);
  },

  setNoReimbursement: async (token: string, noReimbursement: boolean) => {
    const res = await fetch(`${API_BASE}/participant/no-reimbursement?token=${token}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ noReimbursement }),
    });
    return handleResponse<{ noReimbursement: boolean }>(res);
  },

  markComplete: async (token: string, body?: { greenTravelSignature?: string }) => {
    const res = await fetch(`${API_BASE}/participant/mark-complete?token=${token}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body ?? {}),
    });
    return handleResponse<{ success: boolean } | { success: false; missingItems: MissingItem[] }>(res);
  },

  validate: async (token: string) => {
    const res = await fetch(`${API_BASE}/participant/validate?token=${token}`);
    return handleResponse<ValidationResult>(res);
  },

  /**
   * Consolidate all uploaded documents into a coherent journey
   * This should be called when moving from Step 1 (Upload) to Step 2 (Review)
   */
  consolidateJourney: async (token: string, options?: { fresh?: boolean }) => {
    const res = await fetch(`${API_BASE}/participant/consolidate?token=${token}${options?.fresh ? '&fresh=1' : ''}`, {
      method: 'POST',
    });
    return handleResponse<ConsolidationResult>(res);
  },

  /**
   * Get exchange rate for a currency at a specific purchase date
   */
  getExchangeRate: async (token: string, currency: string, purchaseDate?: string) => {
    const params = new URLSearchParams({ currency });
    if (purchaseDate) params.set('purchaseDate', purchaseDate);

    const res = await fetch(`${API_BASE}/participant/exchange-rate?token=${token}&${params}`);
    return handleResponse<ExchangeRateResponse>(res);
  },

  /**
   * Convert amount from a currency to EUR using InforEuro rates
   */
  convertCurrency: async (token: string, amount: number, currency: string, purchaseDate?: string) => {
    const res = await fetch(`${API_BASE}/participant/convert-currency?token=${token}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount, currency, purchaseDate }),
    });
    return handleResponse<CurrencyConversionResponse>(res);
  },

  /**
   * Validate if a city is in a given country using geocoding
   */
  validateCityCountry: async (token: string, city: string, country: string) => {
    const params = new URLSearchParams({ city, country });
    const res = await fetch(`${API_BASE}/participant/validate-city-country?token=${token}&${params}`);
    return handleResponse<CityCountryValidationResponse>(res);
  },

  // Document linking
  /**
   * Link an uploaded document to a trip. With `markAs` the document is also marked as the
   * flight's boarding pass or airline declaration and added next to the trip's ticket;
   * without it, it becomes the trip's main document.
   */
  linkDocumentToTravelItem: async (
    token: string,
    travelItemId: string,
    documentId: string,
    markAs?: 'FLIGHT_BOARDING_PASS' | 'AIRLINE_DECLARATION'
  ) => {
    const res = await fetch(`${API_BASE}/participant/travel-items/${travelItemId}/link-document?token=${token}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ documentId, markAs }),
    });
    return handleResponse<TravelItem>(res);
  },

  unlinkDocumentFromTravelItem: async (token: string, travelItemId: string, documentId: string) => {
    const res = await fetch(`${API_BASE}/participant/travel-items/${travelItemId}/link-document?token=${token}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ documentId }),
    });
    return handleResponse<TravelItem>(res);
  },

  // Declarations of Travel (with signature)
  getDeclarationsOfTravel: async (token: string) => {
    const res = await fetch(`${API_BASE}/participant/declarations-of-travel?token=${token}`);
    return handleResponse<{ declarations: DeclarationOfTravel[] }>(res);
  },

  createDeclarationOfTravel: async (token: string, data: CreateDeclarationOfTravelData) => {
    const res = await fetch(`${API_BASE}/participant/declarations-of-travel?token=${token}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return handleResponse<DeclarationOfTravel>(res);
  },

  deleteDeclarationOfTravel: async (token: string, declarationId: string) => {
    const res = await fetch(`${API_BASE}/participant/declarations-of-travel/${declarationId}?token=${token}`, {
      method: 'DELETE',
    });
    return handleResponse<{ success: boolean }>(res);
  },

  updateDeclarationOfTravel: async (token: string, declarationId: string, data: { travelItemId?: string | null }) => {
    const res = await fetch(`${API_BASE}/participant/declarations-of-travel/${declarationId}?token=${token}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return handleResponse<DeclarationOfTravel>(res);
  },

  // Dissemination Activities
  getDisseminationStatus: async (token: string) => {
    const res = await fetch(`${API_BASE}/participant/dissemination/status?token=${token}`);
    return handleResponse<DisseminationStatus>(res);
  },

  getDisseminationActivities: async (token: string) => {
    const res = await fetch(`${API_BASE}/participant/dissemination/activities?token=${token}`);
    return handleResponse<{ activities: DisseminationActivity[]; disseminationEnabled: boolean }>(res);
  },

  createDisseminationActivity: async (token: string, data: CreateDisseminationActivityData) => {
    const res = await fetch(`${API_BASE}/participant/dissemination/activities?token=${token}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return handleResponse<DisseminationActivity>(res);
  },

  updateDisseminationActivity: async (token: string, activityId: string, data: Partial<CreateDisseminationActivityData>) => {
    const res = await fetch(`${API_BASE}/participant/dissemination/activities/${activityId}?token=${token}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return handleResponse<DisseminationActivity>(res);
  },

  deleteDisseminationActivity: async (token: string, activityId: string) => {
    const res = await fetch(`${API_BASE}/participant/dissemination/activities/${activityId}?token=${token}`, {
      method: 'DELETE',
    });
    return handleResponse<{ success: boolean }>(res);
  },

  uploadDisseminationPhotos: async (token: string, activityId: string, files: File[]) => {
    const formData = new FormData();
    for (const file of files) formData.append('photos', await toUploadableFile(file));

    const res = await fetch(`${API_BASE}/participant/dissemination/activities/${activityId}/photos?token=${token}`, {
      method: 'POST',
      body: formData,
    });
    return handleResponse<{ photos: DisseminationPhoto[]; message: string }>(res);
  },

  deleteDisseminationPhoto: async (token: string, activityId: string, photoId: string) => {
    const res = await fetch(`${API_BASE}/participant/dissemination/activities/${activityId}/photos/${photoId}?token=${token}`, {
      method: 'DELETE',
    });
    return handleResponse<{ success: boolean }>(res);
  },

  // Social Media Posts
  getSocialMediaPosts: async (token: string) => {
    const res = await fetch(`${API_BASE}/participant/dissemination/social-media?token=${token}`);
    return handleResponse<{ posts: SocialMediaPost[] }>(res);
  },

  uploadSocialMediaPost: async (token: string, file: File) => {
    const formData = new FormData();
    formData.append('screenshot', await toUploadableFile(file));

    const res = await fetch(`${API_BASE}/participant/dissemination/social-media?token=${token}`, {
      method: 'POST',
      body: formData,
    });
    return handleResponse<SocialMediaPost>(res);
  },

  deleteSocialMediaPost: async (token: string, postId: string) => {
    const res = await fetch(`${API_BASE}/participant/dissemination/social-media/${postId}?token=${token}`, {
      method: 'DELETE',
    });
    return handleResponse<{ success: boolean }>(res);
  },
};

// =============================================================================
// Organisation API (for organisation dashboard)
// =============================================================================

function getOrgAuthHeaders(): HeadersInit {
  const token = localStorage.getItem('org-token');
  if (token) {
    return {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    };
  }
  return { 'Content-Type': 'application/json' };
}

export const organisationApi = {
  // Auth
  register: async (data: { name: string; email: string; password: string; oid?: string; firstName?: string; source?: SignUpSource | null }) => {
    const res = await fetch(`${API_BASE}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return handleResponse<{ message: string; token: string; organisation: OrganisationInfo }>(res);
  },

  login: async (email: string, password: string) => {
    const res = await fetch(`${API_BASE}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    return handleResponse<{ message: string; token: string; organisation: OrganisationInfo }>(res);
  },

  claimFoundingCredit: async (data: { name: string; email: string; password: string; oid: string }) => {
    const res = await fetch(`${API_BASE}/auth/claim-founding-credit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return handleResponse<{ message: string; token: string; organisation: OrganisationInfo }>(res);
  },

  getMe: async () => {
    const res = await fetch(`${API_BASE}/auth/me`, {
      headers: getOrgAuthHeaders(),
    });
    return handleResponse<{ organisation: OrganisationInfo; stats: { projectCount: number; participantCount: number } }>(res);
  },

  forgotPassword: async (email: string) => {
    const res = await fetch(`${API_BASE}/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    });
    return handleResponse<{ message: string }>(res);
  },

  resetPassword: async (token: string, newPassword: string) => {
    const res = await fetch(`${API_BASE}/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, newPassword }),
    });
    return handleResponse<{ message: string }>(res);
  },

  changePassword: async (currentPassword: string, newPassword: string) => {
    const res = await fetch(`${API_BASE}/auth/change-password`, {
      method: 'POST',
      headers: getOrgAuthHeaders(),
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    return handleResponse<{ message: string }>(res);
  },

  updateProfile: async (data: { name?: string; email?: string } & Partial<OrgBillingFields>) => {
    const res = await fetch(`${API_BASE}/auth/profile`, {
      method: 'PATCH',
      headers: getOrgAuthHeaders(),
      body: JSON.stringify(data),
    });
    return handleResponse<{ message: string; organisation: { id: string; name: string; email: string } & OrgBillingFields }>(res);
  },

  // Dashboard
  getDashboard: async () => {
    const res = await fetch(`${API_BASE}/organisation/dashboard`, {
      headers: getOrgAuthHeaders(),
    });
    return handleResponse<OrgDashboardData>(res);
  },

  /** Remember (on the server) that the welcome has been seen */
  markWelcomeSeen: async () => {
    const res = await fetch(`${API_BASE}/organisation/onboarding`, {
      method: 'PATCH',
      headers: getOrgAuthHeaders(),
      body: JSON.stringify({ welcomeSeen: true }),
    });
    return handleResponse<{ onboarding: OnboardingState }>(res);
  },

  /** "Write to Micky": a question to the support inbox; the answer comes to the organisation's own inbox */
  sendHelpMessage: async (data: { message: string; name?: string; page?: string }) => {
    const res = await fetch(`${API_BASE}/organisation/help-message`, {
      method: 'POST',
      headers: getOrgAuthHeaders(),
      body: JSON.stringify(data),
    });
    return handleResponse<{ sent: boolean; replyTo: string }>(res);
  },

  /** A step of the practice guide that leaves no trace in the practice project itself */
  markPracticeStep: async (step: RememberedPracticeStep) => {
    const res = await fetch(`${API_BASE}/organisation/onboarding`, {
      method: 'PATCH',
      headers: getOrgAuthHeaders(),
      body: JSON.stringify({ practiceStep: step }),
    });
    return handleResponse<{ onboarding: OnboardingState }>(res);
  },

  /** Put the practice guide away (true) or take it out again (false) */
  setPracticeGuideClosed: async (closed: boolean) => {
    const res = await fetch(`${API_BASE}/organisation/onboarding`, {
      method: 'PATCH',
      headers: getOrgAuthHeaders(),
      body: JSON.stringify({ practiceGuideClosed: closed }),
    });
    return handleResponse<{ onboarding: OnboardingState }>(res);
  },

  /** The organisation's practice project; it is made when there is none yet */
  openPracticeProject: async () => {
    const res = await fetch(`${API_BASE}/organisation/practice-project`, { method: 'POST', headers: getOrgAuthHeaders() });
    return handleResponse<{ projectId: string; practice: PracticeOverview | null }>(res);
  },

  /** Start the practice again: a fresh practice project, and the guide at its first step */
  restartPracticeProject: async () => {
    const res = await fetch(`${API_BASE}/organisation/practice-project/restart`, { method: 'POST', headers: getOrgAuthHeaders() });
    return handleResponse<{ projectId: string; practice: PracticeOverview | null }>(res);
  },

  removePracticeProject: async () => {
    const res = await fetch(`${API_BASE}/organisation/practice-project`, { method: 'DELETE', headers: getOrgAuthHeaders() });
    return handleResponse<{ success: boolean }>(res);
  },

  /** Onboarding test account only: throw everything away and start again as a new organisation */
  restartTestAccount: async (credits = 0) => {
    const res = await fetch(`${API_BASE}/organisation/test-account/restart`, {
      method: 'POST',
      headers: getOrgAuthHeaders(),
      body: JSON.stringify({ credits }),
    });
    return handleResponse<TestAccountLogin>(res);
  },

  // Projects
  getProjects: async () => {
    const res = await fetch(`${API_BASE}/organisation/projects`, {
      headers: getOrgAuthHeaders(),
    });
    return handleResponse<{ projects: OrgProject[] }>(res);
  },

  getProject: async (id: string) => {
    const res = await fetch(`${API_BASE}/organisation/projects/${id}`, {
      headers: getOrgAuthHeaders(),
    });
    return handleResponse<{ project: OrgProjectDetail }>(res);
  },

  createProject: async (data: CreateOrgProjectData) => {
    const res = await fetch(`${API_BASE}/organisation/projects`, {
      method: 'POST',
      headers: getOrgAuthHeaders(),
      body: JSON.stringify(data),
    });
    return handleResponse<{ message: string; project: OrgProject; creditUsed: string | null; free?: boolean }>(res);
  },

  updateProject: async (id: string, data: Partial<CreateOrgProjectData>) => {
    const res = await fetch(`${API_BASE}/organisation/projects/${id}`, {
      method: 'PATCH',
      headers: getOrgAuthHeaders(),
      body: JSON.stringify(data),
    });
    return handleResponse<{ message: string; project: OrgProject; recalc?: ProjectRecalcResult }>(res);
  },

  // (Re)send the "project ended — build your trips" email to unsubmitted participants
  notifyProjectEnded: async (id: string) => {
    const res = await fetch(`${API_BASE}/organisation/projects/${id}/notify-ended`, {
      method: 'POST',
      headers: getOrgAuthHeaders(),
    });
    return handleResponse<{ sent: number }>(res);
  },

  // Exchange-rate per-currency overrides
  getProjectCurrencyRates: async (id: string) => {
    const res = await fetch(`${API_BASE}/organisation/projects/${id}/currency-rates`, {
      headers: getOrgAuthHeaders(),
    });
    return handleResponse<ProjectCurrencyRates>(res);
  },

  updateProjectCurrencyRates: async (id: string, overrides: { currencyCode: string; rate: number }[]) => {
    const res = await fetch(`${API_BASE}/organisation/projects/${id}/currency-rates`, {
      method: 'PUT',
      headers: getOrgAuthHeaders(),
      body: JSON.stringify({ overrides }),
    });
    return handleResponse<{ message: string; recalc: ProjectRecalcResult }>(res);
  },

  // Organiser-decided green travel extra for one participant (emails the participant)
  setGreenTravelExtra: async (
    participantId: string,
    data: { foodEur: number | null; accommodationEur: number | null; note?: string | null; notify?: boolean }
  ) => {
    const res = await fetch(`${API_BASE}/organisation/participants/${participantId}/green-travel-extra`, {
      method: 'PATCH',
      headers: getOrgAuthHeaders(),
      body: JSON.stringify(data),
    });
    return handleResponse<{
      participant: { greenTravelFoodEur: number | null; greenTravelAccommodationEur: number | null; greenTravelExtraNote: string | null; greenTravelExtraUpdatedAt: string | null };
      reimbursementSummary: ReimbursementSummary | null;
      /** The participant was emailed about the new amounts */
      emailed?: boolean;
    }>(res);
  },

  deleteProject: async (id: string) => {
    const res = await fetch(`${API_BASE}/organisation/projects/${id}`, {
      method: 'DELETE',
      headers: getOrgAuthHeaders(),
    });
    return handleResponse<{ message: string }>(res);
  },

  // Billing
  getBilling: async () => {
    const res = await fetch(`${API_BASE}/organisation/billing`, {
      headers: getOrgAuthHeaders(),
    });
    return handleResponse<OrgBillingData>(res);
  },

  // Affiliate
  getAffiliate: async () => {
    const res = await fetch(`${API_BASE}/organisation/affiliate`, { headers: getOrgAuthHeaders() });
    return handleResponse<AffiliateDashboardData>(res);
  },

  requestAffiliatePayout: async () => {
    const res = await fetch(`${API_BASE}/organisation/affiliate/request-payout`, {
      method: 'POST',
      headers: getOrgAuthHeaders(),
    });
    return handleResponse<{ success: boolean; pendingBalanceCents: number; message: string }>(res);
  },

  // Settings
  getSettings: async () => {
    const res = await fetch(`${API_BASE}/organisation/settings`, {
      headers: getOrgAuthHeaders(),
    });
    return handleResponse<{ organisation: OrganisationInfo }>(res);
  },

  // Participants
  getProjectParticipants: async (projectId: string) => {
    const res = await fetch(`${API_BASE}/organisation/projects/${projectId}/participants`, {
      headers: getOrgAuthHeaders(),
    });
    return handleResponse<{ participants: OrgParticipant[] }>(res);
  },

  createParticipant: async (projectId: string, data: { firstName: string; lastName: string; email: string; country: string }) => {
    const res = await fetch(`${API_BASE}/organisation/projects/${projectId}/participants`, {
      method: 'POST',
      headers: getOrgAuthHeaders(),
      body: JSON.stringify(data),
    });
    return handleResponse<{ participant: OrgParticipant }>(res);
  },

  /** A list pasted into the page (with or without a header row): what would be added */
  previewPastedParticipants: async (projectId: string, text: string, defaultCountry?: string) => {
    const res = await fetch(`${API_BASE}/organisation/projects/${projectId}/participants/preview-import`, {
      method: 'POST',
      headers: getOrgAuthHeaders(),
      body: JSON.stringify({ text, defaultCountry: defaultCountry || undefined }),
    });
    return handleResponse<ImportPreview>(res);
  },

  /** Adds the participants of a pasted list */
  importPastedParticipants: async (projectId: string, text: string, defaultCountry?: string) => {
    const res = await fetch(`${API_BASE}/organisation/projects/${projectId}/participants/import`, {
      method: 'POST',
      headers: getOrgAuthHeaders(),
      body: JSON.stringify({ text, defaultCountry: defaultCountry || undefined }),
    });
    return handleResponse<ImportResult>(res);
  },

  /** The invitation as the participants of this project will get it (nothing is sent) */
  getInvitationPreview: async (projectId: string) => {
    const res = await fetch(`${API_BASE}/organisation/projects/${projectId}/invitation-preview`, { headers: getOrgAuthHeaders() });
    return handleResponse<{ emailPreview: EmailPreview; example: boolean }>(res);
  },

  /** The invitations of a project: send them now, plan them for a day, or leave them for later */
  setInvitations: async (projectId: string, choice: { when: 'now' } | { when: 'date'; date: string } | { when: 'later' }) => {
    const res = await fetch(`${API_BASE}/organisation/projects/${projectId}/invitations`, {
      method: 'POST',
      headers: getOrgAuthHeaders(),
      body: JSON.stringify(choice),
    });
    return handleResponse<{ inviteAt: string | null; sent: number; failed: { id: string; name: string; reason: string }[] }>(res);
  },

  previewImport: async (projectId: string, file: File) => {
    const formData = new FormData();
    formData.append('file', file);

    const token = localStorage.getItem('org-token');
    const res = await fetch(`${API_BASE}/organisation/projects/${projectId}/participants/preview-import`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: formData,
    });
    return handleResponse<ImportPreview>(res);
  },

  importParticipants: async (projectId: string, file: File) => {
    const formData = new FormData();
    formData.append('file', file);

    const token = localStorage.getItem('org-token');
    const res = await fetch(`${API_BASE}/organisation/projects/${projectId}/participants/import`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: formData,
    });
    return handleResponse<ImportResult>(res);
  },

  getParticipant: async (id: string) => {
    const res = await fetch(`${API_BASE}/organisation/participants/${id}`, {
      headers: getOrgAuthHeaders(),
    });
    return handleResponse<{ participant: OrgParticipantDetail }>(res);
  },

  updateParticipant: async (id: string, data: Partial<{ firstName: string; lastName: string; email: string; country: string; notesInternal: string; maxReimbursementOverride: number | null; greenTravelOverride: boolean | null }>) => {
    const res = await fetch(`${API_BASE}/organisation/participants/${id}`, {
      method: 'PATCH',
      headers: getOrgAuthHeaders(),
      body: JSON.stringify(data),
    });
    return handleResponse<{ participant: OrgParticipant }>(res);
  },

  deleteParticipant: async (id: string) => {
    const res = await fetch(`${API_BASE}/organisation/participants/${id}`, {
      method: 'DELETE',
      headers: getOrgAuthHeaders(),
    });
    return handleResponse<{ success: boolean }>(res);
  },

  // Rebuild a participant's trips from their documents (deletes current trips, keeps documents)
  rebuildParticipantTrips: async (id: string) => {
    const res = await fetch(`${API_BASE}/organisation/participants/${id}/rebuild-trips`, {
      method: 'POST',
      headers: getOrgAuthHeaders(),
    });
    return handleResponse<{ success: boolean; travelItems: number; unreadableDocuments: { docId: string; filename: string }[] }>(res);
  },

  resetParticipant: async (id: string) => {
    const res = await fetch(`${API_BASE}/organisation/participants/${id}/reset`, {
      method: 'POST',
      headers: getOrgAuthHeaders(),
    });
    return handleResponse<{ success: boolean } & EmailShown>(res);
  },

  bulkDeleteParticipants: async (ids: string[]) => {
    const res = await fetch(`${API_BASE}/organisation/participants/bulk-delete`, {
      method: 'POST',
      headers: { ...getOrgAuthHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids }),
    });
    return handleResponse<{ success: boolean; deletedCount: number }>(res);
  },

  /** Before approval the file is a review copy, marked as not approved on every page */
  downloadAuditPdf: async (participantId: string, participantName: string, approved = true) => {
    const res = await fetch(`${API_BASE}/organisation/participants/${participantId}/audit-pdf`, {
      headers: getOrgAuthHeaders(),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error((err as { error?: string }).error || 'Failed to generate audit PDF');
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${approved ? 'Audit' : 'Review_not_approved'}_${participantName.replace(/\s+/g, '_')}.pdf`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  },

  sendMagicLink: async (participantId: string) => {
    const res = await fetch(`${API_BASE}/organisation/participants/${participantId}/send-magic-link`, {
      method: 'POST',
      headers: getOrgAuthHeaders(),
    });
    return handleResponse<{ success: boolean } & EmailShown>(res);
  },

  sendMagicLinksBulk: async (participantIds: string[]) => {
    const res = await fetch(`${API_BASE}/organisation/participants/send-magic-links-bulk`, {
      method: 'POST',
      headers: getOrgAuthHeaders(),
      body: JSON.stringify({ participantIds }),
    });
    return handleResponse<{ results: { id: string; success: boolean }[] } & EmailShown>(res);
  },

  sendReminder: async (participantId: string) => {
    const res = await fetch(`${API_BASE}/organisation/participants/${participantId}/send-reminder`, {
      method: 'POST',
      headers: getOrgAuthHeaders(),
    });
    return handleResponse<{ success: boolean } & EmailShown>(res);
  },

  sendRemindersBulk: async (participantIds: string[]) => {
    const res = await fetch(`${API_BASE}/organisation/participants/send-reminders-bulk`, {
      method: 'POST',
      headers: getOrgAuthHeaders(),
      body: JSON.stringify({ participantIds }),
    });
    return handleResponse<{ results: { id: string; success: boolean }[] } & EmailShown>(res);
  },

  approveParticipant: async (id: string, data?: { amountToReimburse?: number; adminNotes?: string }) => {
    const res = await fetch(`${API_BASE}/organisation/participants/${id}/approve`, {
      method: 'POST',
      headers: getOrgAuthHeaders(),
      body: JSON.stringify(data || {}),
    });
    return handleResponse<{ success: boolean } & EmailShown>(res);
  },

  markPaid: async (id: string) => {
    const res = await fetch(`${API_BASE}/organisation/participants/${id}/mark-paid`, {
      method: 'POST',
      headers: getOrgAuthHeaders(),
    });
    return handleResponse<{ success: boolean } & EmailShown>(res);
  },

  /** Several approved reimbursements at once; one that is not approved (or already paid) comes back with the reason */
  markPaidBulk: async (participantIds: string[]) => {
    const res = await fetch(`${API_BASE}/organisation/participants/mark-paid-bulk`, {
      method: 'POST',
      headers: getOrgAuthHeaders(),
      body: JSON.stringify({ participantIds }),
    });
    return handleResponse<
      {
        results: { id: string; success: boolean; reason?: 'NOT_FOUND' | 'NOT_APPROVED' | 'ALREADY_PAID'; amountEur?: number }[];
        markedPaid: number;
        totalEur: number;
      } & EmailShown
    >(res);
  },

  markAiCheckOk: async (id: string) => {
    const res = await fetch(`${API_BASE}/organisation/participants/${id}/mark-ai-check-ok`, {
      method: 'POST',
      headers: getOrgAuthHeaders(),
    });
    return handleResponse<{ success: boolean }>(res);
  },

  getDocumentUrl: async (participantId: string, documentId: string) => {
    const res = await fetch(`${API_BASE}/organisation/participants/${participantId}/documents/${documentId}/url`, {
      headers: getOrgAuthHeaders(),
    });
    return handleResponse<{ url: string }>(res);
  },

  getReviewFindings: async (participantId: string) => {
    const res = await fetch(`${API_BASE}/organisation/participants/${participantId}/review-findings`, {
      headers: getOrgAuthHeaders(),
    });
    return handleResponse<{ findings: ReviewFinding[] }>(res);
  },

  toggleReviewFinding: async (participantId: string, findingId: string) => {
    const res = await fetch(`${API_BASE}/organisation/participants/${participantId}/review-findings/${findingId}/toggle`, {
      method: 'PATCH',
      headers: getOrgAuthHeaders(),
    });
    return handleResponse<{ finding: ReviewFinding }>(res);
  },

  refreshReviewFindings: async (participantId: string) => {
    const res = await fetch(`${API_BASE}/organisation/participants/${participantId}/review-findings/refresh`, {
      method: 'POST',
      headers: getOrgAuthHeaders(),
    });
    return handleResponse<{ findings: ReviewFinding[] }>(res);
  },

  // Travel Item CRUD
  createTravelItem: async (participantId: string, data: CreateTravelItemData) => {
    const res = await fetch(`${API_BASE}/organisation/participants/${participantId}/travel-items`, {
      method: 'POST',
      headers: getOrgAuthHeaders(),
      body: JSON.stringify(data),
    });
    return handleResponse<TravelItem>(res);
  },

  updateTravelItem: async (participantId: string, itemId: string, data: Partial<CreateTravelItemData>) => {
    const res = await fetch(`${API_BASE}/organisation/participants/${participantId}/travel-items/${itemId}`, {
      method: 'PATCH',
      headers: getOrgAuthHeaders(),
      body: JSON.stringify(data),
    });
    return handleResponse<TravelItem>(res);
  },

  /** Correct a participant's bank details (the participant is emailed about it) */
  updateBankDetails: async (
    participantId: string,
    data: { bankAccountIban: string; bankAccountHolderName: string; bankAccountBic?: string | null; bankName?: string | null }
  ) => {
    const res = await fetch(`${API_BASE}/organisation/participants/${participantId}/bank-details`, {
      method: 'PATCH',
      headers: getOrgAuthHeaders(),
      body: JSON.stringify(data),
    });
    return handleResponse<{ success: boolean }>(res);
  },

  /** Switch "doesn't need reimbursement" on or off (nothing is paid while it is on) */
  setNoReimbursement: async (participantId: string, noReimbursement: boolean) => {
    const res = await fetch(`${API_BASE}/organisation/participants/${participantId}/no-reimbursement`, {
      method: 'PATCH',
      headers: getOrgAuthHeaders(),
      body: JSON.stringify({ noReimbursement }),
    });
    return handleResponse<{ noReimbursement: boolean; summary: ReimbursementSummary | null }>(res);
  },

  /** Correct what the AI read from a receipt (amount, currency, date, meal or hotel) */
  correctReceipt: async (
    participantId: string,
    documentId: string,
    data: { amount: number | null; currency: string; documentDate: string | null; documentType: 'MEAL_RECEIPT' | 'HOTEL_INVOICE' }
  ) => {
    const res = await fetch(`${API_BASE}/organisation/participants/${participantId}/receipts/${documentId}`, {
      method: 'PATCH',
      headers: getOrgAuthHeaders(),
      body: JSON.stringify(data),
    });
    return handleResponse<{ success: boolean }>(res);
  },

  /** Read the receipts again with the trip as context (corrected ones are kept) */
  rereadReceipts: async (participantId: string) => {
    const res = await fetch(`${API_BASE}/organisation/participants/${participantId}/receipts/reread`, {
      method: 'POST',
      headers: getOrgAuthHeaders(),
    });
    return handleResponse<{ read: number; skippedCorrected: number }>(res);
  },

  /** AI draft of a message to the participant, based on the open findings */
  draftMessage: async (participantId: string) => {
    const res = await fetch(`${API_BASE}/organisation/participants/${participantId}/draft-message`, {
      method: 'POST',
      headers: getOrgAuthHeaders(),
    });
    return handleResponse<{ message: string }>(res);
  },

  /** Signed URL of a file the participant sent by email */
  getMessageAttachmentUrl: async (participantId: string, messageId: string, index: number) => {
    const res = await fetch(`${API_BASE}/organisation/participants/${participantId}/messages/${messageId}/attachments/${index}/url`, {
      headers: getOrgAuthHeaders(),
    });
    return handleResponse<{ url: string }>(res);
  },

  /** Add a file the participant sent by email to their documents */
  addMessageAttachment: async (participantId: string, messageId: string, index: number) => {
    const res = await fetch(`${API_BASE}/organisation/participants/${participantId}/messages/${messageId}/attachments/${index}/add`, {
      method: 'POST',
      headers: getOrgAuthHeaders(),
    });
    return handleResponse<{ document: Document; duplicate: boolean }>(res);
  },

  /** Move a trip one place up or down within its day */
  moveTravelItem: async (participantId: string, itemId: string, direction: 'up' | 'down') => {
    const res = await fetch(`${API_BASE}/organisation/participants/${participantId}/travel-items/${itemId}/move`, {
      method: 'POST',
      headers: getOrgAuthHeaders(),
      body: JSON.stringify({ direction }),
    });
    return handleResponse<{ success: boolean }>(res);
  },

  deleteTravelItem: async (participantId: string, itemId: string) => {
    const res = await fetch(`${API_BASE}/organisation/participants/${participantId}/travel-items/${itemId}`, {
      method: 'DELETE',
      headers: getOrgAuthHeaders(),
    });
    return handleResponse<{ success: boolean }>(res);
  },

  // Document management
  uploadDocument: async (participantId: string, file: File, documentType: string) => {
    const formData = new FormData();
    formData.append('file', await toUploadableFile(file)); // an iPhone photo (HEIC) goes up as JPEG
    formData.append('documentType', documentType);
    const token = localStorage.getItem('org-token');
    const res = await fetch(`${API_BASE}/organisation/participants/${participantId}/documents/upload`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: formData,
    });
    // duplicate: the participant already had this exact file (the earlier copy is returned)
    return handleResponse<Document & { duplicate?: boolean }>(res);
  },

  deleteDocument: async (participantId: string, documentId: string) => {
    const res = await fetch(`${API_BASE}/organisation/participants/${participantId}/documents/${documentId}`, {
      method: 'DELETE',
      headers: getOrgAuthHeaders(),
    });
    return handleResponse<{ success: boolean }>(res);
  },

  linkDocument: async (participantId: string, itemId: string, documentId: string) => {
    const res = await fetch(`${API_BASE}/organisation/participants/${participantId}/travel-items/${itemId}/link-document`, {
      method: 'POST',
      headers: getOrgAuthHeaders(),
      body: JSON.stringify({ documentId }),
    });
    return handleResponse<{ success: boolean }>(res);
  },

  unlinkDocument: async (participantId: string, itemId: string, documentId: string) => {
    const res = await fetch(`${API_BASE}/organisation/participants/${participantId}/travel-items/${itemId}/link-document`, {
      method: 'DELETE',
      headers: getOrgAuthHeaders(),
      body: JSON.stringify({ documentId }),
    });
    return handleResponse<{ success: boolean }>(res);
  },

  recalculateSummary: async (participantId: string) => {
    const res = await fetch(`${API_BASE}/organisation/participants/${participantId}/recalculate-summary`, {
      method: 'POST',
      headers: getOrgAuthHeaders(),
    });
    return handleResponse<{ summary: ReimbursementSummary }>(res);
  },

  // Reopen reimbursement
  reopenReimbursement: async (participantId: string, data: { message: string; clearAiReview?: boolean; clearTravelItems?: boolean; clearDocuments?: boolean }) => {
    const res = await fetch(`${API_BASE}/organisation/participants/${participantId}/reopen`, {
      method: 'POST',
      headers: getOrgAuthHeaders(),
      body: JSON.stringify(data),
    });
    return handleResponse<{ success: boolean } & EmailShown>(res);
  },

  // Country Limits
  getCountryLimits: async (projectId: string) => {
    const res = await fetch(`${API_BASE}/organisation/projects/${projectId}/country-limits`, {
      headers: getOrgAuthHeaders(),
    });
    return handleResponse<CountryLimit[]>(res);
  },

  setCountryLimit: async (projectId: string, data: { country: string; maxReimbursementAmount: number; greenTravel?: boolean }) => {
    const res = await fetch(`${API_BASE}/organisation/projects/${projectId}/country-limits`, {
      method: 'POST',
      headers: getOrgAuthHeaders(),
      body: JSON.stringify(data),
    });
    return handleResponse<CountryLimit>(res);
  },

  deleteCountryLimit: async (projectId: string, country: string) => {
    const res = await fetch(`${API_BASE}/organisation/projects/${projectId}/country-limits/${encodeURIComponent(country)}`, {
      method: 'DELETE',
      headers: getOrgAuthHeaders(),
    });
    return handleResponse<{ success: boolean }>(res);
  },

  // Stripe
  createCheckoutSession: async (type: 'SINGLE' | 'PACK_5' | 'PACK_10', invoiceReference?: string) => {
    const res = await fetch(`${API_BASE}/organisation/stripe/create-checkout-session`, {
      method: 'POST',
      headers: { ...getOrgAuthHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ type, invoiceReference: invoiceReference || undefined }),
    });
    return handleResponse<{ url: string }>(res);
  },

  upgradeTestProject: async (projectId: string) => {
    const res = await fetch(`${API_BASE}/organisation/projects/${projectId}/upgrade-from-test`, {
      method: 'POST',
      headers: getOrgAuthHeaders(),
    });
    return handleResponse<{ success: boolean; message: string }>(res);
  },

  expandProjectCapacity: async (projectId: string) => {
    const res = await fetch(`${API_BASE}/organisation/projects/${projectId}/expand-capacity`, {
      method: 'POST',
      headers: getOrgAuthHeaders(),
    });
    return handleResponse<{ success: boolean; newLimit: number; message: string }>(res);
  },

  // Export
  exportProjectCsv: async (projectId: string, projectName: string) => {
    const res = await fetch(`${API_BASE}/organisation/projects/${projectId}/export/csv`, {
      headers: getOrgAuthHeaders(),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.message || 'Failed to export CSV');
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${projectName.replace(/[^a-z0-9]/gi, '_')}_participants.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  },

  exportAuditZip: async (projectId: string, projectName: string) => {
    const res = await fetch(`${API_BASE}/organisation/projects/${projectId}/export/audit-zip`, {
      headers: getOrgAuthHeaders(),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.message || 'Failed to export audit ZIP');
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Audit_${projectName.replace(/[^a-z0-9]/gi, '_')}.zip`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  },
};

// Organisation Types
/** Invoicing identity printed in the "Bill to" block of Stripe invoices (all optional) */
export interface OrgBillingFields {
  legalName?: string | null;
  vatNumber?: string | null;
  registrationNumber?: string | null;
  billingStreet?: string | null;
  billingPostalCode?: string | null;
  billingCity?: string | null;
  billingCountry?: string | null;
}

export interface OrganisationInfo extends OrgBillingFields {
  id: string;
  name: string;
  email: string;
  oid?: string;
  projectCredits: number;
  hasAnnualLicense: boolean;
  annualLicenseExpiresAt?: string;
  annualLicenseStartedAt?: string;
  createdAt?: string;
}

export interface OrgCreditStatus {
  available: number;
  canCreateProject: boolean;
  reason?: string;
}

export interface OrgProject {
  id: string;
  name: string;
  description?: string;
  country: string;
  venueAddress?: string;
  startDate: string;
  endDate: string;
  disseminationEnabled: boolean;
  carRatePerKm: number;
  exchangeRateMode?: ExchangeRateMode;
  exchangeRateManualDate?: string | null;
  aiAnalysisUnlocked?: boolean;
  participantInstructions?: string | null;
  documentDeadline?: string | null;
  contactEmail?: string | null;
  contactPhone?: string | null;
  requireGreenTravelDeclaration?: boolean;
  /** A declaration on honour is not accepted for a missing boarding pass */
  requireAirlineDeclaration?: boolean;
  /** How the green travel extra is worked out, with its limits in EUR */
  greenTravelExtraMode?: GreenTravelExtraMode;
  greenTravelFoodPerDayEur?: number | null;
  greenTravelAccommodationPerNightEur?: number | null;
  participantCount: number;
  creditSource?: string;
  isTestProject: boolean;
  /** The practice project: made-up participants, no emails, counted nowhere */
  isPracticeProject?: boolean;
  maxParticipants?: number;
  /** Invitations planned for a day: they go out by themselves at this moment (null = nothing planned) */
  inviteAt?: string | null;
  createdAt: string;
  updatedAt?: string;
}

export interface OrgProjectDetail extends OrgProject {
  countryLimits: { id: string; country: string; maxReimbursementAmount: number; currency: string; greenTravel: boolean }[];
  participants: { id: string; firstName: string; lastName: string; email: string; country: string; status: string; createdAt: string }[];
}

export interface GreenTravelDeclarationSummary {
  id: string;
  signedAt: string;
  documentId: string | null;
}

/** Organiser-decided green travel extra (food + accommodation), paid on top of the maximum */
export interface GreenTravelExtra {
  foodEur: number;
  accommodationEur: number;
  note: string | null;
  updatedAt: string | null;
}

/**
 * MANUAL = the organiser types the amounts; RECEIPTS = receipts capped per day/night;
 * FIXED = a fixed amount per extra day/night
 */
export type GreenTravelExtraMode = 'MANUAL' | 'RECEIPTS' | 'FIXED';

export type GreenTravelNotCountedReason = 'NO_AMOUNT' | 'NO_RATE' | 'NO_DATE' | 'DURING_PROJECT' | 'NOT_AN_EXTRA_DAY' | 'DUPLICATE';

/** Amounts suggested by the project's green travel rule (see backend utils/greenTravelExtra.ts) */
export interface GreenTravelCalculation {
  mode: 'RECEIPTS' | 'FIXED';
  foodPerDayEur: number;
  accommodationPerNightEur: number;
  extraDays: string[];
  extraNights: string[];
  /** RECEIPTS: project days with a trip (e.g. the last day), when food receipts count too */
  projectTravelDays?: string[];
  foodEur: number;
  accommodationEur: number;
  foodDays: { date: string; spentEur: number; countedEur: number }[];
  accommodationSpentEur: number;
  accommodationCapEur: number;
  /** duplicateOf: for DUPLICATE, the upload of the same receipt that counts instead */
  notCounted: { id: string; filename: string; kind: 'FOOD' | 'ACCOMMODATION'; date: string | null; amountEur: number | null; reason: GreenTravelNotCountedReason; duplicateOf?: string }[];
  /** Receipt dates read a year off that were corrected to the trip's year */
  correctedDates: { id: string; filename: string; from: string; to: string }[];
}

export interface GreenTravelSuggestion {
  totalTravelDays: number;
  extraTravelDays: number;
  firstTravelDate: string | null;
  lastTravelDate: string | null;
  receipts: {
    id: string;
    renamedFilename: string;
    documentType: DocumentType;
    mimeType?: string;
    uploadDate?: string;
    /** false while the AI has not read the receipt yet (a few seconds after the upload) */
    read?: boolean;
    amount: number | null;
    currency: string | null;
    documentDate: string | null;
    /** In EUR (green travellers only), null when unknown */
    amountEur?: number | null;
    /** Corrected by the organiser */
    corrected?: boolean;
    /** The same receipt was uploaded before (this file name); it isn't added up twice */
    duplicateOf?: string | null;
  }[];
  /** The project's rule; the calculation is only there for green travellers when the rule isn't MANUAL */
  mode?: GreenTravelExtraMode;
  calculation?: GreenTravelCalculation | null;
}

export type GettingStartedStep = 'PROJECT' | 'PARTICIPANTS' | 'AMOUNTS' | 'INVITATIONS';

/** The one next step for an organisation that has not sent its first invitations yet */
export interface GettingStarted {
  complete: boolean;
  steps: { id: GettingStartedStep; done: boolean }[];
  next: GettingStartedStep | null;
  /** The project the next step is about; null when it still has to be created */
  projectId: string | null;
  /** That project is the automatic "Test Project" of an older sign-up, still as it was created */
  projectIsPlaceholder: boolean;
  countriesWithoutAmount: string[];
}

export interface OrgDashboardData {
  organisation: {
    id: string;
    name: string;
    email: string;
    isAffiliate?: boolean;
    affiliateActive?: boolean;
    isTestAccount?: boolean;
    createdAt?: string;
    /** The first name of whoever signed up, when they gave one */
    contactFirstName?: string | null;
  };
  credits: OrgCreditStatus;
  /** The first project is free for up to maxParticipants participants */
  freeProject?: { available: boolean; maxParticipants: number };
  /** What the organisation has seen of the first-run guidance (remembered on the server) */
  onboarding?: OnboardingState;
  gettingStarted?: GettingStarted;
  /** The practice project with its guide; null when there is none (it can be made on request) */
  practice?: PracticeOverview | null;
  /** EasyReimburse support is looking along: no welcome, nothing is remembered as seen */
  supportSession?: boolean;
  stats: { projectCount: number; totalParticipants: number };
  projects: OrgProject[];
  recentPurchases: OrgPurchase[];
}

export interface OnboardingState {
  welcomeSeenAt?: string;
  practice?: { seen?: RememberedPracticeStep[]; closedAt?: string };
}

/** The five things to try in the practice project, in order */
export type PracticeStep = 'MEET' | 'APPROVE' | 'QUESTION' | 'PARTICIPANT' | 'AUDIT';
/** The steps that leave no trace in the practice project and are remembered with the organisation */
export type RememberedPracticeStep = 'MEET' | 'AUDIT';

export interface PracticeGuide {
  projectId: string;
  steps: {
    id: PracticeStep;
    done: boolean;
    /** The made-up participant the step is about (null: about the project, or they were deleted) */
    participantId: string | null;
    /** False when the participant the step needs was deleted */
    possible: boolean;
  }[];
  next: PracticeStep | null;
  complete: boolean;
  /** The organisation put the guide away */
  closed: boolean;
  /** The participant the organiser plays, with the token of their page */
  you: { participantId: string; firstName: string; token: string } | null;
}

export interface PracticeOverview {
  projectId: string;
  name: string;
  guide: PracticeGuide;
}

/** An email as it would have been sent (practice project: shown instead of sent) */
export interface EmailPreview {
  to: string;
  fromName: string | null;
  subject: string;
  text: string;
  html: string | null;
}

/** What an action answers with when its email was written but not sent */
export interface EmailShown {
  emailPreview?: EmailPreview;
  /** How many emails were written instead of sent (several participants at once) */
  emailPreviewCount?: number;
}

export interface OrgPurchase {
  id: string;
  type: string;
  amountCents: number;
  currency: string;
  creditsGranted: number;
  status?: string;
  stripeInvoiceUrl?: string;
  invoiceReference?: string | null;
  createdAt: string;
  completedAt?: string;
}

export interface OrgBillingData {
  credits: OrgCreditStatus & { projectCredits: number };
  purchases: OrgPurchase[];
  organisation?: { isAffiliate: boolean; affiliateActive: boolean };
  /** What the next invoice's "Bill to" block will show */
  invoiceDetails?: {
    name: string;
    registrationNumber: string | null;
    vatNumber: string | null;
    street: string | null;
    postalCode: string | null;
    city: string | null;
    country: string | null;
    complete: boolean;
  };
}

export interface AffiliateCustomerPurchase {
  purchaseId: string;
  completedAt: string | null;
  purchaseType: string;
  amountCents: number;
  commissionCents: number;
  commissionStatus: 'PENDING' | 'PAID' | 'REVERSED';
}

export interface AffiliateCustomer {
  orgName: string;
  linkedAt: string;
  /** Linked by EasyReimburse instead of through the code: commission counts from linkedAt on */
  addedByHand?: boolean;
  purchases: AffiliateCustomerPurchase[];
}

export interface AffiliateDashboardData {
  affiliateCode: string | null;
  commissionRate: number | null;
  affiliateActive: boolean;
  linkedCustomers: AffiliateCustomer[];
  totalEarnedCents: number;
  pendingBalanceCents: number;
  minPayoutCents: number;
}

export interface SuperAdminAffiliate {
  id: string;
  name: string;
  email: string;
  affiliateCode: string | null;
  affiliateActive: boolean;
  commissionRate: number | null;
  linkedCustomerCount: number;
  totalEarnedCents: number;
  pendingBalanceCents: number;
  createdAt: string;
}

/** Super-admin: one customer of an affiliate */
export interface AffiliateCustomerLink {
  linkId: string;
  organisationId: string;
  name: string;
  email: string;
  linkedAt: string;
  /** Super admin who linked it by hand; null = the customer used the affiliate's code */
  addedBy: string | null;
  /** Purchases from before the link (they earn the affiliate nothing) */
  purchasesBeforeLink: number;
  commissionCount: number;
  commissionCents: number;
  /** A hand-made link without commission can be undone */
  removable: boolean;
}

export interface AffiliateCustomersData {
  affiliate: { id: string; name: string; affiliateCode: string | null; affiliateActive: boolean; commissionRate: number | null };
  customers: AffiliateCustomerLink[];
  /** Organisations that are not linked to any affiliate yet */
  available: { id: string; name: string; email: string; createdAt: string; completedPurchases: number }[];
  linkedToOtherAffiliates: number;
}

export type ExchangeRateMode = 'PURCHASE_DATE' | 'PROJECT_END_DATE' | 'MANUAL_DATE';

export interface CreateOrgProjectData {
  name: string;
  description?: string;
  /** true = the free first project (up to 10 participants), false = use a credit */
  free?: boolean;
  country: string;
  venueAddress?: string;
  startDate: string;
  endDate: string;
  disseminationEnabled?: boolean;
  carRatePerKm?: number;
  exchangeRateMode?: ExchangeRateMode;
  exchangeRateManualDate?: string | null;
  aiAnalysisUnlocked?: boolean;
  participantInstructions?: string | null;
  documentDeadline?: string | null;
  contactEmail?: string | null;
  contactPhone?: string | null;
  requireGreenTravelDeclaration?: boolean;
  requireAirlineDeclaration?: boolean;
  greenTravelExtraMode?: GreenTravelExtraMode;
  greenTravelFoodPerDayEur?: number | null;
  greenTravelAccommodationPerNightEur?: number | null;
}

export interface ProjectRecalcResult {
  participantsUpdated: number;
  itemsUpdated: number;
  itemsSkippedPaid: number;
  itemsSkippedOverride: number;
}

export interface ProjectCurrencyRates {
  exchangeRateMode: ExchangeRateMode;
  exchangeRateManualDate: string | null;
  overrides: { currencyCode: string; rate: number }[];
  detectedCurrencies: { currencyCode: string; effectiveRate: number; hasOverride: boolean }[];
}

export interface OrgParticipant {
  id: string;
  projectId: string;
  firstName: string;
  lastName: string;
  email: string;
  country: string;
  status: ParticipantStatus;
  /** The participant ticked "I don't need reimbursement": nothing is paid while it is on */
  noReimbursement?: boolean;
  lastMagicLinkSentAt?: string;
  createdAt: string;
  reimbursementSummary?: ReimbursementSummary;
  _count?: {
    documents: number;
    travelItems: number;
  };
  disseminationStatus?: {
    hasActivity: boolean;
    hasSocialMedia: boolean;
  };
}

/** The same person in another project, with trips that can't all have happened */
export interface OtherProjectOverlap {
  participantId: string;
  projectId: string;
  projectName: string;
  projectStart: string;
  projectEnd: string;
  matchedBy: 'email' | 'name';
  /** Days with trips in both files */
  sameDays: { date: string; here: string[]; there: string[] }[];
  /** Trips in this file while the other project was running */
  hereDuringOther: { date: string; trip: string }[];
  /** Trips in the other file while this project was running */
  thereDuringThis: { date: string; trip: string }[];
}

/** A participant's email reply, received through the inbox and summarised by AI */
export interface OrgParticipantMessage {
  id: string;
  fromEmail: string;
  fromName: string | null;
  subject: string | null;
  textBody: string;
  receivedAt: string;
  aiSummary: string | null;
  aiSuggestions: { text: string; travelItemId: string | null }[];
  attachments: { name: string; contentType: string; size: number; documentId: string | null }[];
  forwardedTo: string | null;
  forwardedAt: string | null;
}

export interface OrgParticipantDetail extends OrgParticipant {
  magicLinkToken: string;
  magicLinkActive: boolean;
  aiReviewStatus: 'NOT_STARTED' | 'PENDING' | 'COMPLETE' | 'FAILED';
  bankAccountIban?: string;
  bankAccountHolderName?: string;
  bankAccountBic?: string;
  bankName?: string;
  personalAddress?: string;
  personalCity?: string;
  personalPostalCode?: string;
  personalCountry?: string;
  notesInternal?: string;
  participantNote?: string;
  documents: Document[];
  travelItems: TravelItem[];
  declarationsOnHonor: Declaration[];
  declarationsOfTravel: DeclarationOfTravel[];
  changeLogEntries: ChangeLogEntry[];
  /** Effective values (individual override if set, else the country limit) */
  maxReimbursementForCountry?: number;
  greenTravel?: boolean;
  /** Raw overrides (null = country default) and the country defaults themselves */
  maxReimbursementOverride?: number | null;
  greenTravelOverride?: boolean | null;
  countryMaxReimbursement?: number;
  countryGreenTravel?: boolean;
  greenTravelFoodEur?: number | null;
  greenTravelAccommodationEur?: number | null;
  greenTravelExtraNote?: string | null;
  greenTravelExtraUpdatedAt?: string | null;
  greenTravelSuggestion?: GreenTravelSuggestion;
  greenTravelDeclaration?: GreenTravelDeclarationSummary | null;
  /** The same person's trips in another project of the organisation that clash with these */
  otherProjects?: OtherProjectOverlap[];
  /** Trips or files changed after the AI review looked at them (null when up to date) */
  reviewOutdated?: { reviewedAt: string; changes: string[] } | null;
  /** Who switched "doesn't need reimbursement" on */
  noReimbursementSetBy?: 'PARTICIPANT' | 'ORGANISATION' | null;
  /** Email replies from the participant (via the inbox), newest first */
  messages?: OrgParticipantMessage[];
  /** What was written to the participant, what they answered and the steps in between, newest first */
  history?: HistoryEntry[];
  /** The last time the file was given back, and what is different since (null: never reopened) */
  reopened?: ReopenedView | null;
  project: {
    id: string;
    name: string;
    country: string;
    startDate: string;
    endDate: string;
    disseminationEnabled: boolean;
    carRatePerKm: number;
    /** The practice project: this participant is made up */
    isPracticeProject?: boolean;
  };
}

export interface ConsolidationResult {
  success: boolean;
  message: string;
  travelItems: TravelItem[];
  warnings: string[];
  /** Files the AI could not read; the analysis ran without them */
  unreadableDocuments?: { docId: string; filename: string }[];
  missingDocuments?: { type: string; description: string }[];
  documentLinks?: { invoiceDocId: string; boardingPassDocId: string; reason: string }[];
}

// Types
export interface DashboardStats {
  totalProjects: number;
  totalParticipants: number;
  statusCounts: {
    draft: number;
    participantComplete: number;
    adminApproved: number;
    paid: number;
  };
  totalReimbursementEur: number;
  totalToReimburse: number;
  recentProjects: {
    id: string;
    name: string;
    country: string;
    startDate: string;
    endDate: string;
    participantStats: {
      total: number;
      complete: number;
      approved: number;
      paid: number;
    };
  }[];
}

export interface Project {
  id: string;
  name: string;
  description?: string;
  country: string;
  startDate: string;
  endDate: string;
  createdAt: string;
  stats: {
    totalParticipants: number;
    complete: number;
    approved: number;
    paid: number;
    totalAmount: number;
    allPaid: boolean;
  };
}

export interface ProjectDetail {
  id: string;
  name: string;
  description?: string;
  country: string;
  startDate: string;
  endDate: string;
  createdAt: string;
  countryLimits: CountryLimit[];
}

export interface CountryLimit {
  id: string;
  projectId: string;
  country: string;
  maxReimbursementAmount: number;
  currency: string;
  greenTravel: boolean;
}

export interface CreateProjectData {
  name: string;
  description?: string;
  country: string;
  startDate: string;
  endDate: string;
  disseminationEnabled?: boolean;
}

export interface Participant {
  id: string;
  projectId: string;
  firstName: string;
  lastName: string;
  email: string;
  country: string;
  status: ParticipantStatus;
  noReimbursement?: boolean;
  lastMagicLinkSentAt?: string;
  reopenedAt?: string;
  reopenMessage?: string;
  project?: {
    name: string;
    country: string;
    disseminationEnabled?: boolean;
  };
  reimbursementSummary?: ReimbursementSummary;
  _count?: {
    documents: number;
    travelItems: number;
    socialMediaPosts?: number;
  };
  disseminationStatus?: {
    hasActivity: boolean;
    hasSocialMedia: boolean;
  };
}

export interface ParticipantDetail extends Participant {
  magicLinkToken: string;
  bankAccountIban?: string;
  bankAccountHolderName?: string;
  bankAccountBic?: string;
  bankName?: string;
  personalAddress?: string;
  personalCity?: string;
  personalPostalCode?: string;
  personalCountry?: string;
  notesInternal?: string;
  participantNote?: string;
  documents: Document[];
  travelItems: TravelItem[];
  declarationsOnHonor: Declaration[];
  changeLogEntries: ChangeLogEntry[];
  maxReimbursementForCountry?: number;
  disseminationStatus?: {
    hasActivity: boolean;
    hasSocialMedia: boolean;
  };
}

export type ParticipantStatus = 'DRAFT' | 'PARTICIPANT_COMPLETE' | 'ADMIN_APPROVED' | 'PAID';

export interface UpdateParticipantData {
  firstName?: string;
  lastName?: string;
  email?: string;
  country?: string;
  notesInternal?: string;
}

export interface ReimbursementSummary {
  id: string;
  participantId: string;
  totalEur: number;
  maxReimbursementAllowed: number;
  amountToReimburse: number;
  greenTravelExtraEur?: number;
  adminNotes?: string;
  aiCheckOk: boolean;
  adminApproved: boolean;
  paid: boolean;
}

export interface Document {
  id: string;
  participantId: string;
  storedFilePath: string;
  originalFilename: string;
  renamedFilename: string;
  mimeType: string;
  fileSize: number;
  uploadDate: string;
  documentType: DocumentType;
  ocrText?: string;
  /** Quick AI read of the document (amount/date for receipts) */
  extraction?: { amount: number | null; currency: string | null; documentDate: string | null; merchantName: string | null } | null;
  /** Other participants in the project who claimed the same file or receipt (organiser view) */
  sharedWith?: { participantId: string; name: string; filename: string; how: 'same file' | 'same receipt' }[];
}

export type DocumentType =
  | 'FLIGHT_INVOICE'
  | 'FLIGHT_BOARDING_PASS'
  | 'AIRLINE_DECLARATION'
  | 'TRAIN_TICKET'
  | 'BUS_TICKET'
  | 'FUEL_RECEIPT'
  | 'GREEN_TRAVEL_DECLARATION'
  | 'HOTEL_INVOICE'
  | 'MEAL_RECEIPT'
  | 'BANK_TRANSACTION'
  | 'LUGGAGE_INVOICE'
  | 'INTERRAIL_PASS'
  | 'OTHER';

export interface TravelItem {
  id: string;
  participantId: string;
  documentId?: string;
  additionalDocumentIds?: string;  // JSON array of additional document IDs
  modeOfTransport: TransportMode;
  fromLocation: string;
  toLocation: string;
  departureDate: string;
  arrivalDate?: string;
  /** "HH:MM" from the ticket, when printed */
  departureTime?: string | null;
  /** Organiser's order within a day (null = automatic) */
  sortOrder?: number | null;
  bookingReference?: string;
  flightNumber?: string;
  amountOriginal: number;
  currencyOriginal: string;
  purchaseDate?: string;
  amountEur: number;
  comment?: string;
  consolidationNotes?: string;
  // Edit tracking
  manuallyEdited?: boolean;
  originalAmountFromAi?: number;
  priceMissing?: boolean;
  // Round-trip bookings
  isRoundTrip?: boolean;
  bookingId?: string | null;  // Shared by all legs of the same booking (round-trip / multi-leg)
  tripGroupId?: string;  // Legacy
  priceAllocation?: number;  // Legacy
  totalGroupPrice?: number;  // Legacy
  amountIncludedInRoundTrip?: boolean;  // True if this leg's amount is included in another leg's round-trip price
  // Luggage fee merged into this flight
  luggageAmount?: number;
  luggageAmountEur?: number;
  luggageDocumentId?: string;
  purchaseDateAutoFilled?: boolean;
  // Multi-passenger bookings
  numberOfPassengers?: number;
  participantPortion?: number;
  // Car travel specific
  distanceKm?: number;
  isDriverCarpool?: boolean;
  // Validation
  routeMatchesCountry?: boolean;
  validationWarnings?: string;
  // User confirmation
  checked?: boolean;
  // Exclusion from reimbursement
  excludedFromReimbursement?: boolean;
  /** ORGANISATION = the organisation decided not to reimburse this trip */
  exclusionReason?: 'HOSTING_ORG_PAID' | 'OTHER' | 'ORGANISATION' | 'GREEN_TRAVEL_EXTRA' | null;
  // Currency and company info
  originalCurrencyFromAi?: string | null;
  exchangeRateOverride?: number | null;
  companyName?: string | null;
}

export type TransportMode = 'PLANE' | 'TRAIN' | 'BUS' | 'CAR' | 'FERRY' | 'OTHER';

export interface CreateTravelItemData {
  modeOfTransport: TransportMode;
  fromLocation: string;
  toLocation: string;
  departureDate: string;
  arrivalDate?: string;
  bookingReference?: string;
  flightNumber?: string;
  amountOriginal: number;
  currencyOriginal: string;
  purchaseDate?: string | null;
  amountEur: number;
  comment?: string;
  // Document linking (for updates)
  documentId?: string | null;
  additionalDocumentIds?: string | null;  // JSON array string
  // Car travel specific
  distanceKm?: number;
  isDriverCarpool?: boolean;
  // Organisation overrides
  exchangeRateOverride?: number | null;
  companyName?: string | null;
  // Luggage or other extras bought separately (EUR, organiser)
  luggageAmountEur?: number | null;
  // Reimbursement decision
  excludedFromReimbursement?: boolean;
  exclusionReason?: 'HOSTING_ORG_PAID' | 'OTHER' | 'ORGANISATION' | 'GREEN_TRAVEL_EXTRA' | null;
}

/** One line in the history with a participant (backend: services/organisation/history.ts) */
export interface HistoryEntry {
  id: string;
  at: string;
  type: 'EMAIL' | 'REPLY' | 'STEP';
  kind: string;
  who: 'YOU' | 'PARTICIPANT' | 'EASYREIMBURSE';
  title: string;
  /** The organiser's own words, or the gist of the participant's reply */
  message: string | null;
  /** The email that went with it; status SENT | FAILED | SHOWN | NOT_SENT | RECEIVED */
  email: { subject: string; text: string; to: string; status: string } | null;
}

/** One thing that changed in a file after it was given back (backend: utils/fileChanges.ts) */
export interface FileChange {
  kind: 'TRIP_ADDED' | 'TRIP_REMOVED' | 'TRIP_CHANGED' | 'FILE_ADDED' | 'FILE_REMOVED' | 'FILE_CHANGED' | 'BANK_CHANGED' | 'AMOUNT_CHANGED' | 'OTHER';
  title: string;
  details: string[];
  tripId?: string;
  documentId?: string;
}

export interface ReopenedView {
  id: string | null;
  reopenedAt: string;
  message: string | null;
  resubmittedAt: string | null;
  /** false: reopened before the file was kept as it was; only what was logged since is known */
  exact: boolean;
  changes: FileChange[];
}

export interface Declaration {
  id: string;
  participantId: string;
  missingDocumentType: DocumentType;
  description: string;
  reason: string;
  place: string;
  declarationDate: string;
}

export interface CreateDeclarationData {
  missingDocumentType: DocumentType;
  description: string;
  reason: string;
  place: string;
}

export interface ChangeLogEntry {
  id: string;
  participantId: string;
  userType: 'PARTICIPANT' | 'ADMIN' | 'ORGANISATION' | 'SUPPORT' | 'SYSTEM';
  fieldName: string;
  previousValue?: string;
  newValue?: string;
  changedAt: string;
}

export interface ReviewFinding {
  id: string;
  severity: 'critical' | 'important' | 'info';
  message: string;
  category: string;
  checked: boolean;
  travelItemId?: string | null;
  /** The documents this finding is about (highlighted in the documents list) */
  documentIds?: string[];
  createdAt: string;
}

export interface BankDetails {
  bankAccountIban: string;
  bankAccountHolderName: string;
  bankAccountBic?: string;
  bankName?: string;
  personalAddress?: string;
  personalCity?: string;
  personalPostalCode?: string;
  personalCountry?: string;
}

export interface ImportPreview {
  /** Participants that will be created (people already in the project excluded) */
  totalRows: number;
  /** Column headers as written in the file */
  columns: string[];
  preview: {
    row?: number;
    firstName: string;
    lastName: string;
    email: string;
    country: string;
  }[];
  /** Required columns that weren't found, e.g. ["email"] */
  missingColumns?: string[];
  /** The list had no header row: the columns were recognised by what is in them */
  headerless?: boolean;
  skipped?: { row: number; reason: string }[];
  skippedCount?: number;
  alreadyInProject?: number;
  /** Free places left in the project (null = no limit) */
  remainingSlots?: number | null;
  isTestProject?: boolean;
  detected?: { delimiter: string; encoding: string };
}

export interface ImportResult {
  success: boolean;
  created: number;
  errors: { row: number; error: string }[];
  participants: Participant[];
}

export interface MissingItem {
  type: 'document' | 'field' | 'data';
  description: string;
  travelItemId?: string;
  documentType?: DocumentType;
}

export interface ValidationResult {
  isComplete: boolean;
  missingItems: MissingItem[];
  warnings: string[];
  aiCheckPassed: boolean;
}

export interface ParticipantAuthResponse {
  participant: {
    id: string;
    firstName: string;
    lastName: string;
    email: string;
    country: string;
    status: ParticipantStatus;
    bankAccountIban?: string;
    bankAccountHolderName?: string;
    bankAccountBic?: string;
    bankName?: string;
    personalAddress?: string;
    personalCity?: string;
    personalPostalCode?: string;
    personalCountry?: string;
    participantNote?: string;
    detectedHomeCountry?: string | null;
    homeCountryConfidence?: number | null;
    homeCountryReasoning?: string | null;
    reopenedAt?: string;
    reopenMessage?: string;
    noReimbursement?: boolean;
  };
  project: {
    id: string;
    name: string;
    description?: string;
    country: string;
    startDate: string;
    endDate: string;
    disseminationEnabled?: boolean;
    carRatePerKm?: number;
    aiAnalysisUnlocked?: boolean;
    participantInstructions?: string | null;
    documentDeadline?: string | null;
    contactEmail?: string | null;
    contactPhone?: string | null;
    isPracticeProject?: boolean;
    organisation?: {
      id: string;
      name: string;
      oid?: string;
    } | null;
  };
  /**
   * The practice project: an organiser is trying the participant's page with a made-up
   * participant. The one they play gets sample tickets and sample bank details.
   */
  practice?: {
    playedByOrganiser: boolean;
    sampleBankDetails: {
      bankAccountIban: string;
      bankAccountHolderName: string;
      bankAccountBic: string;
      bankName: string;
      personalAddress: string;
      personalPostalCode: string;
      personalCity: string;
      personalCountry: string;
    } | null;
  } | null;
  documents: Document[];
  travelItems: TravelItem[];
  reimbursementSummary?: ReimbursementSummary;
  declarationsOnHonor: Declaration[];
  declarationsOfTravel?: DeclarationOfTravel[];
  maxReimbursementForCountry?: number;
  greenTravel?: boolean;
  greenTravelExtra?: GreenTravelExtra | null;
  /** Hotel/meal receipts may still be added (green travel extra not yet settled, not paid) */
  receiptUploadsOpen?: boolean;
  greenTravelDeclaration?: GreenTravelDeclarationSummary | null;
  requireGreenTravelDeclaration?: boolean;
  /** The organisation doesn't accept a declaration on honour for a missing boarding pass */
  requireAirlineDeclaration?: boolean;
  validation: ValidationResult;
  disseminationStatus?: {
    hasDisseminationActivity: boolean;
    hasSocialMediaPost: boolean;
  };
}

export interface DocumentUploadResponse {
  document: Document;
  /** The same file was already uploaded: this is the earlier copy, nothing new was added */
  duplicate?: boolean;
  message?: string;
  extractedTravelItems: TravelItem[];
  analysis: {
    confidence: number;
    warnings: string[];
  };
}

export interface ExchangeRateResponse {
  currency: string;
  rateToEur: number;
  year?: number;
  month?: number;
  supportedCurrencies: string[];
}

export interface CurrencyConversionResponse {
  originalAmount: number;
  originalCurrency: string;
  eurAmount: number;
  rateToEur: number;
  purchaseDate: string;
  year: number;
  month: number;
}

export interface CityCountryValidationResponse {
  city: string;
  expectedCountry: string;
  detectedCountry: string | null;
  matches: boolean;
}

// Declaration on Honor (Declaration of Travel) types
export interface DeclarationOfTravel {
  id: string;
  participantId: string;
  travelItemId?: string;
  name: string;
  modeOfTransport: TransportMode;
  fromPlace: string;
  toPlace: string;
  travelDate: string;
  flightNumber?: string;
  bookingReference?: string;
  dateOfBirth: string;
  idNumber: string;
  sendingOrgName: string;
  sendingOrgOid?: string;
  sendingOrgAddress: string;
  reason?: string | null;
  isCarTravel?: boolean;
  licensePlate?: string | null;
  driverName?: string | null;
  signatureDataUrl: string;
  signedAt: string;
  generatedPdfPath?: string;
  travelItem?: {
    id: string;
    modeOfTransport: TransportMode;
    fromLocation: string;
    toLocation: string;
    departureDate: string;
    flightNumber?: string;
  };
}

export interface CreateDeclarationOfTravelData {
  travelItemId?: string;
  name: string;
  modeOfTransport: TransportMode;
  fromPlace: string;
  toPlace: string;
  travelDate: string;
  flightNumber?: string;
  bookingReference?: string;
  dateOfBirth: string;
  idNumber: string;
  sendingOrgName: string;
  sendingOrgOid?: string;
  sendingOrgAddress: string;
  signatureDataUrl: string;
  reason?: string;
  isCarTravel?: boolean;
  licensePlate?: string;
  driverName?: string;
}

// Dissemination types
export interface DisseminationStatus {
  disseminationEnabled: boolean;
  hasDisseminationActivity: boolean;
  hasSocialMediaPost: boolean;
  activityCount: number;
  socialMediaCount: number;
}

export interface DisseminationActivity {
  id: string;
  projectId: string;
  country: string;
  title: string;
  description: string;
  activityDate?: string;
  createdById: string;
  createdAt: string;
  photos: DisseminationPhoto[];
  createdBy: {
    id: string;
    firstName: string;
    lastName: string;
  };
  isOwner: boolean;
}

export interface DisseminationPhoto {
  id: string;
  disseminationActivityId: string;
  storedFilePath: string;
  originalFilename: string;
  mimeType: string;
  fileSize: number;
  uploadedAt: string;
}

export interface CreateDisseminationActivityData {
  title: string;
  description: string;
  activityDate?: string;
}

export interface SocialMediaPost {
  id: string;
  participantId: string;
  storedFilePath: string;
  originalFilename: string;
  mimeType: string;
  fileSize: number;
  description?: string;
  uploadedAt: string;
}

// =============================================================================
// Super Admin API
// =============================================================================

function getSuperAdminHeaders(): HeadersInit {
  const token = superAdminToken();
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

export interface SuperAdminParticipantSummary {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  status: string;
  magicLinkToken: string;
  magicLinkActive: boolean;
  tokenExpiresAt?: string;
  createdAt: string;
}

export interface SuperAdminProject {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  /** The organisation's practice project: made-up participants, not a real project */
  isPracticeProject?: boolean;
  participants: SuperAdminParticipantSummary[];
}

export interface SuperAdminPurchase {
  id: string;
  type: string;
  amountCents: number;
  currency: string;
  creditsGranted: number;
  status: string;
  completedAt?: string;
  createdAt: string;
}

export interface SuperAdminOrg {
  id: string;
  name: string;
  email: string;
  projectCredits: number;
  hasAnnualLicense: boolean;
  annualLicenseExpiresAt?: string;
  isActive: boolean;
  createdAt: string;
  projects: SuperAdminProject[];
  purchases: SuperAdminPurchase[];
}

export interface SupportKeyInfo {
  id: string;
  label: string | null;
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
  lastUsedAt: string | null;
  useCount: number;
  active: boolean;
}

export interface TestAccountInfo {
  /** Where the test organisation's emails go, prefilled with a sensible address */
  suggestedEmail: string;
  maxCredits: number;
  account: {
    id: string;
    name: string;
    email: string;
    createdAt: string;
    projectCredits: number;
    projects: number;
    participants: number;
  } | null;
}

export interface TestAccountLogin {
  token: string;
  organisation: { id: string; name: string; email?: string; projectCredits: number };
}

export const superAdminApi = {
  /** The onboarding test account: an organisation that starts from scratch on every start */
  getTestAccount: async () => {
    const res = await fetch(`${API_BASE}/super-admin/test-account`, { headers: getSuperAdminHeaders() });
    return handleResponse<TestAccountInfo>(res);
  },

  startTestAccount: async (options: { email?: string; credits?: number; sendWelcomeEmail?: boolean }) => {
    const res = await fetch(`${API_BASE}/super-admin/test-account/start`, {
      method: 'POST',
      headers: getSuperAdminHeaders(),
      body: JSON.stringify(options),
    });
    return handleResponse<TestAccountLogin>(res);
  },

  /** Sign in to the test account as it is now, without starting over */
  openTestAccount: async () => {
    const res = await fetch(`${API_BASE}/super-admin/test-account/open`, {
      method: 'POST',
      headers: getSuperAdminHeaders(),
    });
    return handleResponse<TestAccountLogin>(res);
  },

  /** Open an organisation's own dashboard as support (2 hours) */
  startSupportSession: async (organisationId: string) => {
    const res = await fetch(`${API_BASE}/super-admin/organisations/${organisationId}/support-session`, {
      method: 'POST',
      headers: getSuperAdminHeaders(),
    });
    return handleResponse<{ token: string; organisation: { id: string; name: string }; expiresInMinutes: number }>(res);
  },

  getSupportKeys: async () => {
    const res = await fetch(`${API_BASE}/super-admin/support-keys`, { headers: getSuperAdminHeaders() });
    return handleResponse<{ keys: SupportKeyInfo[] }>(res);
  },

  createSupportKey: async (label: string) => {
    const res = await fetch(`${API_BASE}/super-admin/support-keys`, {
      method: 'POST',
      headers: getSuperAdminHeaders(),
      body: JSON.stringify({ label }),
    });
    return handleResponse<{ key: string; id: string; expiresAt: string }>(res);
  },

  revokeSupportKey: async (id: string) => {
    const res = await fetch(`${API_BASE}/super-admin/support-keys/${id}/revoke`, {
      method: 'POST',
      headers: getSuperAdminHeaders(),
    });
    return handleResponse<{ success: boolean }>(res);
  },

  getOrganisations: async () => {
    const res = await fetch(`${API_BASE}/super-admin/organisations`, { headers: getSuperAdminHeaders() });
    return handleResponse<{ organisations: SuperAdminOrg[]; stats: { totalOrganisations: number; totalProjects: number; totalCreditsOutstanding: number } }>(res);
  },

  getOrganisation: async (id: string) => {
    const res = await fetch(`${API_BASE}/super-admin/organisations/${id}`, { headers: getSuperAdminHeaders() });
    return handleResponse<{ organisation: SuperAdminOrg }>(res);
  },

  updateOrgEmail: async (id: string, email: string, reason: string) => {
    const res = await fetch(`${API_BASE}/super-admin/organisations/${id}`, {
      method: 'PATCH',
      headers: getSuperAdminHeaders(),
      body: JSON.stringify({ email, reason }),
    });
    return handleResponse<{ message: string; organisation: SuperAdminOrg }>(res);
  },

  grantCredits: async (orgId: string, credits: number) => {
    const res = await fetch(`${API_BASE}/super-admin/organisations/${orgId}/grant-credits`, {
      method: 'POST',
      headers: getSuperAdminHeaders(),
      body: JSON.stringify({ credits }),
    });
    return handleResponse<{ message: string }>(res);
  },

  toggleOrgActive: async (orgId: string) => {
    const res = await fetch(`${API_BASE}/super-admin/organisations/${orgId}/toggle-active`, {
      method: 'POST',
      headers: getSuperAdminHeaders(),
    });
    return handleResponse<{ message: string; organisation: SuperAdminOrg }>(res);
  },

  forceReopenParticipant: async (participantId: string, message?: string) => {
    const res = await fetch(`${API_BASE}/super-admin/participants/${participantId}/force-reopen`, {
      method: 'POST',
      headers: getSuperAdminHeaders(),
      body: JSON.stringify({ message }),
    });
    return handleResponse<{ message: string; previousStatus: string }>(res);
  },

  regenerateParticipantToken: async (participantId: string, sendEmail: boolean) => {
    const res = await fetch(`${API_BASE}/super-admin/participants/${participantId}/regenerate-token`, {
      method: 'POST',
      headers: getSuperAdminHeaders(),
      body: JSON.stringify({ sendEmail }),
    });
    return handleResponse<{ message: string; newToken: string; magicLink: string; tokenExpiresAt: string }>(res);
  },

  mergeParticipants: async (targetId: string, sourceId: string) => {
    const res = await fetch(`${API_BASE}/super-admin/participants/${targetId}/merge-from/${sourceId}`, {
      method: 'POST',
      headers: getSuperAdminHeaders(),
    });
    return handleResponse<{ message: string; targetId: string; sourceDeleted: string }>(res);
  },

  transferParticipant: async (participantId: string, targetProjectId: string) => {
    const res = await fetch(`${API_BASE}/super-admin/participants/${participantId}/transfer-to-project`, {
      method: 'POST',
      headers: getSuperAdminHeaders(),
      body: JSON.stringify({ targetProjectId }),
    });
    return handleResponse<{ message: string }>(res);
  },

  recalculateTokenExpiry: async (projectId: string) => {
    const res = await fetch(`${API_BASE}/super-admin/projects/${projectId}/recalculate-token-expiry`, {
      method: 'POST',
      headers: getSuperAdminHeaders(),
    });
    return handleResponse<{ message: string; participantsUpdated: number; newTokenExpiresAt: string }>(res);
  },

  refundPurchase: async (purchaseId: string, reason: string) => {
    const res = await fetch(`${API_BASE}/super-admin/purchases/${purchaseId}/refund`, {
      method: 'POST',
      headers: getSuperAdminHeaders(),
      body: JSON.stringify({ reason }),
    });
    return handleResponse<{ message: string; creditsRestored: number }>(res);
  },

  // Affiliates
  getAffiliates: async () => {
    const res = await fetch(`${API_BASE}/super-admin/affiliates`, { headers: getSuperAdminHeaders() });
    return handleResponse<{ affiliates: SuperAdminAffiliate[] }>(res);
  },

  /** An affiliate's customers, and the organisations that can still be added to it */
  getAffiliateCustomers: async (affiliateOrgId: string) => {
    const res = await fetch(`${API_BASE}/super-admin/affiliates/${affiliateOrgId}/customers`, { headers: getSuperAdminHeaders() });
    return handleResponse<AffiliateCustomersData>(res);
  },

  /** Link organisations to an affiliate by hand; commission starts with their next purchase */
  addAffiliateCustomers: async (affiliateOrgId: string, organisationIds: string[]) => {
    const res = await fetch(`${API_BASE}/super-admin/affiliates/${affiliateOrgId}/customers`, {
      method: 'POST',
      headers: getSuperAdminHeaders(),
      body: JSON.stringify({ organisationIds }),
    });
    return handleResponse<{ message: string; added: { id: string; name: string }[] }>(res);
  },

  /** Undo a link that was made by hand and has not earned commission */
  removeAffiliateCustomer: async (affiliateOrgId: string, linkId: string) => {
    const res = await fetch(`${API_BASE}/super-admin/affiliates/${affiliateOrgId}/customers/${linkId}`, {
      method: 'DELETE',
      headers: getSuperAdminHeaders(),
    });
    return handleResponse<{ message: string }>(res);
  },

  createAffiliate: async (data: { organisationId: string; affiliateCode: string; commissionRate: number }) => {
    const res = await fetch(`${API_BASE}/super-admin/affiliates`, {
      method: 'POST',
      headers: getSuperAdminHeaders(),
      body: JSON.stringify(data),
    });
    return handleResponse<{ message: string }>(res);
  },

  toggleAffiliateActive: async (orgId: string) => {
    const res = await fetch(`${API_BASE}/super-admin/affiliates/${orgId}/toggle-active`, {
      method: 'PATCH',
      headers: getSuperAdminHeaders(),
    });
    return handleResponse<{ message: string; affiliateActive: boolean }>(res);
  },

  getAffiliatePayoutRequests: async () => {
    const res = await fetch(`${API_BASE}/super-admin/affiliates/payout-requests`, { headers: getSuperAdminHeaders() });
    return handleResponse<{ affiliates: Array<{ id: string; name: string; email: string; affiliateCode: string | null; pendingBalanceCents: number }> }>(res);
  },

  confirmAffiliatePayout: async (orgId: string, notes?: string) => {
    const res = await fetch(`${API_BASE}/super-admin/affiliates/${orgId}/confirm-payout`, {
      method: 'POST',
      headers: getSuperAdminHeaders(),
      body: JSON.stringify({ notes }),
    });
    return handleResponse<{ payout: { id: string; amountCents: number }; commissionsUpdated: number; totalCents: number }>(res);
  },
};
