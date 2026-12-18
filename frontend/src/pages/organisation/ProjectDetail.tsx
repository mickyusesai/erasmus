import { useState, useCallback, useMemo, useEffect } from 'react';
import { useParams, Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { useDropzone } from 'react-dropzone';
import {
  ArrowLeft,
  Upload,
  Send,
  Trash2,
  Settings,
  FileText,
  UserPlus,
  ChevronUp,
  ChevronDown,
  Users,
  Share2,
  Search,
  Bell,
  Download,
  X,
  Archive,
  Plus,
  RefreshCw,
  Info,
  Gift,
  Sparkles,
  ExternalLink,
  ClipboardList,
  Euro,
} from 'lucide-react';
import { CountryLimitRow } from '../../components/organisation/CountryLimitRow';
import { SetAmountsModal, type CountryWithoutAmount } from '../../components/organisation/SetAmountsModal';
import { PracticeBanner } from '../../components/organisation/PracticeBanner';
import { PracticeGuidePanel, useMarkPracticeStep, usePractice } from '../../components/organisation/PracticeGuidePanel';
import { showEmailInstead } from '../../components/organisation/EmailPreview';
import { MarkPaidModal } from '../../components/organisation/MarkPaidModal';
import { PlannedInvitations } from '../../components/organisation/PlannedInvitations';
import { PasteParticipants } from '../../components/organisation/PasteParticipants';
import { Card, CardContent, CardHeader } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { organisationApi, OrgParticipant, ImportPreview, ExchangeRateMode, ProjectRecalcResult, CreateOrgProjectData, GreenTravelExtraMode } from '../../services/api';
import { clsx } from 'clsx';

// Helper function to format dates as DD-MM-YYYY (European format)
function formatDate(dateInput: string | Date): string {
  const date = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  const day = date.getDate().toString().padStart(2, '0');
  const month = (date.getMonth() + 1).toString().padStart(2, '0');
  const year = date.getFullYear();
  return `${day}-${month}-${year}`;
}

type TabType = 'overview' | 'settings';
type SortField = 'name' | 'country' | 'status' | 'check' | 'amount';
type SortDirection = 'asc' | 'desc';

export default function OrgProjectDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();
  const [activeTab, setActiveTab] = useState<TabType>(searchParams.get('tab') === 'settings' ? 'settings' : 'overview');
  const [isDownloadingZip, setIsDownloadingZip] = useState(false);
  const markPracticeStep = useMarkPracticeStep();

  // Check if logged in
  useEffect(() => {
    const token = localStorage.getItem('org-token');
    if (!token) {
      navigate('/org/login');
    }
  }, [navigate]);

  const { data: projectData, isLoading } = useQuery({
    queryKey: ['org-project', id],
    queryFn: () => organisationApi.getProject(id!),
    enabled: !!id,
    retry: false,
  });

  const { data: participantsData } = useQuery({
    queryKey: ['org-participants', id],
    queryFn: () => organisationApi.getProjectParticipants(id!),
    enabled: !!id,
  });

  const { data: countryLimits } = useQuery({
    queryKey: ['org-country-limits', id],
    queryFn: () => organisationApi.getCountryLimits(id!),
    enabled: !!id,
  });

  const deleteMutation = useMutation({
    mutationFn: () => organisationApi.deleteProject(id!),
    onSuccess: () => {
      toast.success('Project deleted');
      navigate('/org/dashboard');
    },
    onError: (error: Error) => {
      toast.error(error.message || 'Failed to delete project');
    },
  });

  const upgradeProjectMutation = useMutation({
    mutationFn: () => organisationApi.upgradeTestProject(id!),
    onSuccess: () => {
      toast.success('Project upgraded: it now has room for 60 participants.');
      queryClient.invalidateQueries({ queryKey: ['org-project', id] });
      queryClient.invalidateQueries({ queryKey: ['org-dashboard'] });
    },
    onError: (error: Error) => {
      toast.error(error.message || 'Failed to upgrade project');
    },
  });

  const expandCapacityMutation = useMutation({
    mutationFn: () => organisationApi.expandProjectCapacity(id!),
    onSuccess: (data) => {
      toast.success(data.message);
      queryClient.invalidateQueries({ queryKey: ['org-project', id] });
      queryClient.invalidateQueries({ queryKey: ['org-dashboard'] });
    },
    onError: (error: Error) => {
      toast.error(error.message || 'Failed to expand capacity');
    },
  });

  if (isLoading) {
    return (
      <div className="min-h-screen bg-gray-50">
        <div className="max-w-7xl mx-auto px-4 py-8">
          <div className="animate-pulse space-y-6">
            <div className="h-8 w-48 bg-gray-200 rounded-lg" />
            <div className="h-64 bg-gray-200 rounded-2xl" />
          </div>
        </div>
      </div>
    );
  }

  if (!projectData?.project) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="bg-white p-8 rounded-lg shadow-md text-center">
          <p className="text-red-600 mb-4">Project not found or access denied.</p>
          <Link
            to="/org/dashboard"
            className="px-4 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700"
          >
            Back to Dashboard
          </Link>
        </div>
      </div>
    );
  }

  const project = projectData.project;
  const participants = participantsData?.participants || [];
  // The practice project: made-up participants to try things with (no own participants, no credits)
  const isPractice = !!project.isPracticeProject;

  const settingsNeedsAttention = (countryLimits || []).some((limit: any) => limit.maxReimbursementAmount === 0);

  const tabs: { id: TabType; label: string; icon: React.ElementType }[] = [
    { id: 'overview', label: 'Overview', icon: FileText },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  return (
    <div className="min-h-screen bg-gray-50">
      {/* In the practice project the guide sits in the bottom corner: room to scroll clear of it */}
      <div className={clsx('max-w-7xl mx-auto px-4 py-8', isPractice && 'pb-80')}>
        <div className="space-y-6 animate-fadeIn">
          {/* Header (on a narrow screen the buttons go below the name instead of off the screen) */}
          <div className="flex flex-wrap items-center gap-4">
            <Link
              to="/org/dashboard"
              className="p-2 hover:bg-gray-100 rounded-lg transition-colors"
            >
              <ArrowLeft className="w-5 h-5 text-gray-600" />
            </Link>
            <div className="flex-1 min-w-[12rem]">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl font-bold text-gray-900">{project.name}</h1>
                {project.isTestProject && (
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-emerald-100 text-emerald-700">
                    Free project
                  </span>
                )}
                {isPractice && (
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-primary-100 text-primary-700">
                    Practice project
                  </span>
                )}
              </div>
              <p className="text-gray-500">
                {project.country} &middot;{' '}
                {formatDate(project.startDate)} -{' '}
                {formatDate(project.endDate)}
                {project.maxParticipants && !isPractice && (
                  <> &middot; Max {project.maxParticipants} participants</>
                )}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                loading={isDownloadingZip}
                onClick={async () => {
                  setIsDownloadingZip(true);
                  try {
                    await organisationApi.exportAuditZip(id!, project.name);
                    if (isPractice) markPracticeStep('AUDIT');
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : 'No approved participants to export');
                  } finally {
                    setIsDownloadingZip(false);
                  }
                }}
              >
                <Download className="w-4 h-4 mr-2" />
                Download Audit ZIPs
              </Button>
              <Button
                variant="secondary"
                onClick={async () => {
                  try {
                    await organisationApi.exportProjectCsv(id!, project.name);
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : 'Failed to export CSV');
                  }
                }}
              >
                <Download className="w-4 h-4 mr-2" />
                Export CSV
              </Button>
            </div>
          </div>

          {/* The practice project: what it is, and how to start it again */}
          {isPractice && <PracticeBanner />}

          {/* Invitations planned for a day: when they go out, and the ways to change that */}
          {!isPractice && project.inviteAt && (
            <PlannedInvitations projectId={id!} inviteAt={project.inviteAt} waiting={participants.filter((p) => !p.lastMagicLinkSentAt).length} />
          )}

          {/* Free project: what it includes and how to get room for more */}
          {project.isTestProject && (
            <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <Gift className="w-5 h-5 text-emerald-600 flex-shrink-0 mt-0.5" />
                  <div>
                    <h3 className="font-medium text-emerald-900">Free project</h3>
                    <p className="text-sm text-emerald-800 mt-1">
                      This project is free for up to {project.maxParticipants || 10} participants. Need room for more? Upgrade it to a
                      full project with 60 places for 1 credit. No credit yet?{' '}
                      <Link to="/org/billing" className="underline font-medium">Buy one on the Billing page</Link>.
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => {
                    if (window.confirm('Upgrade this free project to a full project? This uses 1 credit and gives you room for 60 participants.')) {
                      upgradeProjectMutation.mutate();
                    }
                  }}
                  disabled={upgradeProjectMutation.isPending}
                  className="flex-shrink-0 px-3 py-1.5 bg-emerald-600 text-white text-sm font-medium rounded-lg hover:bg-emerald-700 transition-colors disabled:opacity-60"
                >
                  {upgradeProjectMutation.isPending ? 'Upgrading…' : 'Upgrade (1 credit)'}
                </button>
              </div>
            </div>
          )}

          {/* Capacity Banner for full projects near or at limit */}
          {!project.isTestProject && !isPractice && project.maxParticipants && participants.length >= project.maxParticipants - 5 && (
            <div className="bg-blue-50 border border-blue-200 rounded-xl p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <Users className="w-5 h-5 text-blue-600 flex-shrink-0 mt-0.5" />
                  <div>
                    <h3 className="font-medium text-blue-800">
                      {participants.length >= project.maxParticipants ? 'Participant limit reached' : 'Approaching participant limit'}
                    </h3>
                    <p className="text-sm text-blue-700 mt-1">
                      {participants.length} of {project.maxParticipants} slots used. Use 1 credit to add 60 more slots.
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => {
                    if (window.confirm('Expand this project\'s capacity by 60 participants? This will use 1 credit.')) {
                      expandCapacityMutation.mutate();
                    }
                  }}
                  disabled={expandCapacityMutation.isPending}
                  className="flex-shrink-0 px-3 py-1.5 bg-blue-600 text-white text-sm font-medium rounded-lg hover:bg-blue-700 transition-colors disabled:opacity-60"
                >
                  {expandCapacityMutation.isPending ? 'Expanding…' : '+60 slots (1 credit)'}
                </button>
              </div>
            </div>
          )}

          {/* Tabs */}
          <div className="border-b border-gray-200">
            <nav className="flex gap-6">
              {tabs.map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={clsx(
                    'flex items-center gap-2 py-3 px-1 border-b-2 text-sm font-medium transition-colors',
                    activeTab === tab.id
                      ? 'border-primary-500 text-primary-600'
                      : 'border-transparent text-gray-500 hover:text-gray-700'
                  )}
                >
                  <tab.icon className="w-4 h-4" />
                  {tab.label}
                  {tab.id === 'settings' && settingsNeedsAttention && (
                    <span className="ml-1 w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
                  )}
                </button>
              ))}
            </nav>
          </div>

          {/* Tab Content */}
          {activeTab === 'overview' && (
            <OverviewTab
              project={project}
              projectId={id!}
              participants={participants}
              countryLimits={countryLimits || []}
            />
          )}
          {activeTab === 'settings' && (
            <SettingsTab
              project={project}
              projectId={id!}
              countryLimits={countryLimits || []}
              participantCountByCountry={participants.reduce<Record<string, number>>((acc, p) => {
                acc[p.country] = (acc[p.country] || 0) + 1;
                return acc;
              }, {})}
              hasParticipants={participants.length > 0}
              approvedCount={participants.filter(p => p.status === 'ADMIN_APPROVED' || p.status === 'PAID').length}
              onDelete={() => {
                if (confirm('Are you sure you want to delete this project? This will also delete all participant data and uploaded documents.')) {
                  deleteMutation.mutate();
                }
              }}
              isDeleting={deleteMutation.isPending}
            />
          )}
        </div>
      </div>
      {isPractice && <PracticeGuidePanel page={{ kind: 'project', projectId: id! }} />}
    </div>
  );
}

// Progress status for participant
type ProgressStatus = 'no_docs' | 'has_docs' | 'missing_items' | 'complete' | 'approved' | 'paid';

function getProgressStatus(participant: OrgParticipant): { status: ProgressStatus; label: string } {
  const { status, reimbursementSummary, _count } = participant;

  if (status === 'PAID') {
    return { status: 'paid', label: 'Paid' };
  }
  if (status === 'ADMIN_APPROVED') {
    return { status: 'approved', label: 'Approved' };
  }
  if (status === 'PARTICIPANT_COMPLETE') {
    if (reimbursementSummary && !reimbursementSummary.aiCheckOk) {
      return { status: 'missing_items', label: 'Needs review' };
    }
    return { status: 'complete', label: 'Complete' };
  }
  // DRAFT status
  if (!_count || _count.documents === 0) {
    return { status: 'no_docs', label: 'No documents' };
  }
  if (reimbursementSummary && !reimbursementSummary.aiCheckOk) {
    return { status: 'missing_items', label: 'Missing items' };
  }
  return { status: 'has_docs', label: 'In progress' };
}

function OverviewTab({
  project,
  projectId,
  participants,
  countryLimits
}: {
  project: any;
  projectId: string;
  participants: OrgParticipant[];
  countryLimits: any[];
}) {
  const [showImportModal, setShowImportModal] = useState(false);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showPasteModal, setShowPasteModal] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isDownloadingAuditZip, setIsDownloadingAuditZip] = useState(false);
  // The practice project has its own made-up participants; one of them the organiser plays
  const isPractice = !!project.isPracticeProject;
  const { practice } = usePractice(isPractice);
  const played = isPractice ? practice?.guide.you ?? null : null;
  const markPracticeStep = useMarkPracticeStep();
  const [searchParams, setSearchParams] = useSearchParams();
  /** Maximum amounts that are still missing, asked for before the action that needs them */
  const [amountsNeeded, setAmountsNeeded] = useState<{ countries: CountryWithoutAmount[]; saveLabel: string; then: (() => void) | null } | null>(null);
  const aiNoticeKey = `ai-notice-dismissed-${projectId}`;
  const [showAiNotice, setShowAiNotice] = useState(() => !localStorage.getItem(aiNoticeKey));
  const auditNudgeKey = `audit-nudge-dismissed-${projectId}`;
  const [showAuditNudge, setShowAuditNudge] = useState(
    () => !localStorage.getItem(auditNudgeKey)
  );
  const queryClient = useQueryClient();
  const sortStorageKey = `participant-sort-${projectId}`;
  const [sortField, setSortField] = useState<SortField>(() => {
    try {
      const saved = localStorage.getItem(sortStorageKey);
      if (saved) return (JSON.parse(saved).field as SortField) || 'name';
    } catch { /* ignore */ }
    return 'name';
  });
  const [sortDirection, setSortDirection] = useState<SortDirection>(() => {
    try {
      const saved = localStorage.getItem(sortStorageKey);
      if (saved) return (JSON.parse(saved).direction as SortDirection) || 'asc';
    } catch { /* ignore */ }
    return 'asc';
  });
  useEffect(() => {
    localStorage.setItem(sortStorageKey, JSON.stringify({ field: sortField, direction: sortDirection }));
  }, [sortField, sortDirection, sortStorageKey]);
  const [searchQuery, setSearchQuery] = useState('');

  // Form state for adding individual participant
  const [newParticipant, setNewParticipant] = useState({
    firstName: '',
    lastName: '',
    email: '',
    country: '',
  });

  const stats = {
    total: participants.length,
    draft: participants.filter((p) => p.status === 'DRAFT').length,
    complete: participants.filter((p) => p.status === 'PARTICIPANT_COMPLETE').length,
    approved: participants.filter((p) => p.status === 'ADMIN_APPROVED').length,
    paid: participants.filter((p) => p.status === 'PAID').length,
    totalAmount: participants.reduce(
      (sum, p) => sum + (p.reimbursementSummary?.amountToReimburse || 0),
      0
    ),
    // What participants claim before country/individual limits are applied (travel + green travel extra)
    requestedTotal: participants.reduce(
      (sum, p) => sum + (p.reimbursementSummary?.totalEur || 0) + (p.reimbursementSummary?.greenTravelExtraEur || 0),
      0
    ),
    // Budget ceiling if every participant received their maximum
    maximumTotal: participants.reduce(
      (sum, p) => sum + (p.reimbursementSummary?.maxReimbursementAllowed || 0),
      0
    ),
  };

  // Filter participants by search
  const filteredParticipants = useMemo(() => {
    if (!searchQuery.trim()) return participants;
    const q = searchQuery.toLowerCase();
    return participants.filter((p) =>
      `${p.firstName} ${p.lastName}`.toLowerCase().includes(q) ||
      p.email.toLowerCase().includes(q) ||
      p.country.toLowerCase().includes(q)
    );
  }, [participants, searchQuery]);

  // Sort participants
  const sortedParticipants = useMemo(() => {
    const sorted = [...filteredParticipants].sort((a, b) => {
      let aVal: string | number = '';
      let bVal: string | number = '';

      switch (sortField) {
        case 'name':
          aVal = `${a.lastName} ${a.firstName}`.toLowerCase();
          bVal = `${b.lastName} ${b.firstName}`.toLowerCase();
          break;
        case 'country':
          aVal = a.country.toLowerCase();
          bVal = b.country.toLowerCase();
          break;
        case 'status':
          const statusOrder = { PAID: 0, ADMIN_APPROVED: 1, PARTICIPANT_COMPLETE: 2, DRAFT: 3 };
          aVal = statusOrder[a.status] ?? 4;
          bVal = statusOrder[b.status] ?? 4;
          break;
        case 'check':
          const checkOrder = { paid: 0, approved: 1, complete: 2, missing_items: 3, has_docs: 4, no_docs: 5 };
          aVal = checkOrder[getProgressStatus(a).status];
          bVal = checkOrder[getProgressStatus(b).status];
          break;
        case 'amount':
          aVal = a.reimbursementSummary?.amountToReimburse || 0;
          bVal = b.reimbursementSummary?.amountToReimburse || 0;
          break;
      }

      if (typeof aVal === 'string' && typeof bVal === 'string') {
        return sortDirection === 'asc' ? aVal.localeCompare(bVal) : bVal.localeCompare(aVal);
      }
      return sortDirection === 'asc' ? (aVal as number) - (bVal as number) : (bVal as number) - (aVal as number);
    });
    return sorted;
  }, [filteredParticipants, sortField, sortDirection]);

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortDirection('asc');
    }
  };

  const SortHeader = ({ field, children }: { field: SortField; children: React.ReactNode }) => (
    <th
      className="px-4 py-3 cursor-pointer hover:bg-gray-100 transition-colors select-none"
      onClick={() => handleSort(field)}
    >
      <div className="flex items-center gap-1">
        {children}
        {sortField === field && (
          sortDirection === 'asc' ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />
        )}
      </div>
    </th>
  );

  const sendMagicLinksMutation = useMutation({
    mutationFn: (ids: string[]) => organisationApi.sendMagicLinksBulk(ids),
    onSuccess: (result) => {
      const notSent = result.results.filter((r) => !r.success).length;
      // In the practice project nothing is sent: the email is shown instead
      if (showEmailInstead(result)) {
        // shown
      } else if (notSent > 0) {
        toast.error(`${result.results.length - notSent} sent, ${notSent} could not be sent. They still say "Send Link" in the list.`, { duration: 8000 });
      } else {
        toast.success('Magic links sent');
      }
      queryClient.invalidateQueries({ queryKey: ['org-participants'] });
      queryClient.invalidateQueries({ queryKey: ['org-dashboard'] });
      setSelectedIds([]);
    },
    onError: () => {
      toast.error('Failed to send magic links');
    },
  });

  const sendRemindersMutation = useMutation({
    mutationFn: (ids: string[]) => organisationApi.sendRemindersBulk(ids),
    onSuccess: (result) => {
      if (!showEmailInstead(result)) toast.success('Reminders sent');
      queryClient.invalidateQueries({ queryKey: ['org-participants'] });
      setSelectedIds([]);
    },
    onError: () => {
      toast.error('Failed to send reminders');
    },
  });

  const createParticipantMutation = useMutation({
    mutationFn: (data: typeof newParticipant) =>
      organisationApi.createParticipant(projectId, data),
    onSuccess: () => {
      toast.success('Participant added successfully');
      queryClient.invalidateQueries({ queryKey: ['org-participants'] });
      queryClient.invalidateQueries({ queryKey: ['org-country-limits'] });
      setShowAddModal(false);
      setNewParticipant({ firstName: '', lastName: '', email: '', country: '' });
    },
    onError: (error: Error) => {
      toast.error(error.message || 'Failed to add participant');
    },
  });

  const [showDeleteConfirm, setShowDeleteConfirm] = useState<string | null>(null);
  const [showBulkDeleteConfirm, setShowBulkDeleteConfirm] = useState(false);

  // Mark several approved reimbursements as paid at once: everyone approved, or a selection.
  // `asked` is how many were picked; those not approved yet (or paid already) are left out.
  const [toMarkPaid, setToMarkPaid] = useState<{ ids: string[]; asked: number } | null>(null);
  const approvedParticipants = participants.filter((p) => p.status === 'ADMIN_APPROVED');
  const markPaidMutation = useMutation({
    mutationFn: (ids: string[]) => organisationApi.markPaidBulk(ids),
    onSuccess: (result) => {
      const notMarked = result.results.length - result.markedPaid;
      if (showEmailInstead(result)) {
        // practice project: the email is shown instead of sent
      } else if (notMarked > 0) {
        toast.error(`${result.markedPaid} marked as paid, ${notMarked} could not be marked. Check their status in the list.`, { duration: 8000 });
      } else {
        toast.success(`${result.markedPaid} participant${result.markedPaid !== 1 ? 's' : ''} marked as paid`);
      }
      queryClient.invalidateQueries({ queryKey: ['org-participants'] });
      queryClient.invalidateQueries({ queryKey: ['org-project'] });
      queryClient.invalidateQueries({ queryKey: ['org-dashboard'] });
      setSelectedIds([]);
      setToMarkPaid(null);
    },
    onError: (error: Error) => toast.error(error.message || 'Could not mark them as paid'),
  });

  // Trips are built by the AI once the project has ended, unless the organiser opens it earlier
  const projectEnded = !!project.endDate && new Date() >= new Date(project.endDate);
  const aiOpen = projectEnded || !!project.aiAnalysisUnlocked;
  const openAiMutation = useMutation({
    mutationFn: () => organisationApi.updateProject(projectId, { aiAnalysisUnlocked: true }),
    onSuccess: () => {
      toast.success('Participants can let the AI build their trips from now on');
      queryClient.invalidateQueries({ queryKey: ['org-project', projectId] });
    },
    onError: (err: Error) => toast.error(err.message || 'Could not change this'),
  });

  const deleteParticipantMutation = useMutation({
    mutationFn: (participantId: string) => organisationApi.deleteParticipant(participantId),
    onSuccess: () => {
      toast.success('Participant deleted');
      queryClient.invalidateQueries({ queryKey: ['org-project'] });
      queryClient.invalidateQueries({ queryKey: ['org-participants'] });
      queryClient.invalidateQueries({ queryKey: ['org-country-limits'] });
      setShowDeleteConfirm(null);
    },
    onError: (error: Error) => {
      toast.error(error.message || 'Failed to delete participant');
    },
  });

  const bulkDeleteMutation = useMutation({
    mutationFn: (ids: string[]) => organisationApi.bulkDeleteParticipants(ids),
    onSuccess: (data) => {
      toast.success(`Deleted ${data.deletedCount} participants`);
      queryClient.invalidateQueries({ queryKey: ['org-project'] });
      queryClient.invalidateQueries({ queryKey: ['org-participants'] });
      queryClient.invalidateQueries({ queryKey: ['org-country-limits'] });
      setSelectedIds([]);
      setShowBulkDeleteConfirm(false);
    },
    onError: (error: Error) => {
      toast.error(error.message || 'Failed to delete participants');
    },
  });

  /** Sending countries of these participants that have no maximum amount yet */
  const countriesWithoutAmount = (ids: string[]): CountryWithoutAmount[] => {
    const withAmount = new Set((countryLimits || []).filter((limit: any) => limit.maxReimbursementAmount > 0).map((limit: any) => limit.country));
    const counts = new Map<string, number>();
    for (const p of participants) {
      if (ids.includes(p.id) && !withAmount.has(p.country)) counts.set(p.country, (counts.get(p.country) || 0) + 1);
    }
    return [...counts.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([country, count]) => ({ country, participants: count }));
  };

  /**
   * Runs an action that emails participants. When their maximum amounts are still missing,
   * they are asked for first, on the spot, and the action runs after saving: participants
   * should see what they can get back when they open their link.
   */
  const withAmounts = (ids: string[], action: () => void) => {
    const missing = countriesWithoutAmount(ids);
    if (missing.length === 0) action();
    else setAmountsNeeded({ countries: missing, saveLabel: 'Save and send', then: action });
  };

  // A link from the dashboard's next step opens that step here (?do=add, amounts or invite), once
  const requested = searchParams.get('do');
  useEffect(() => {
    if (!requested) return;
    if (requested === 'add') {
      setShowAddModal(true);
    } else if (requested === 'amounts') {
      if (participants.length === 0 || !countryLimits) return; // still loading
      const missing = countriesWithoutAmount(participants.map((p) => p.id));
      if (missing.length > 0) setAmountsNeeded({ countries: missing, saveLabel: 'Save', then: null });
    } else if (requested === 'invite') {
      if (participants.length === 0) return; // still loading
      // The ones who have no link yet are ticked, so "Send Magic Links" is right there
      setSelectedIds(participants.filter((p) => !p.lastMagicLinkSentAt).map((p) => p.id));
    }
    const rest = new URLSearchParams(searchParams);
    rest.delete('do');
    setSearchParams(rest, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requested, participants.length, countryLimits]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]
    );
  };

  const toggleSelectAll = () => {
    if (selectedIds.length === participants.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(participants.map((p) => p.id));
    }
  };


  const disseminationEnabled = project.disseminationEnabled;

  return (
    <div className="space-y-6">
      {/* Stats Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-4">
        <Card>
          <CardContent className="p-4">
            <p className="text-sm text-gray-500">Total</p>
            <p className="text-2xl font-bold text-gray-900">{stats.total}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-sm text-gray-500">In Progress</p>
            <p className="text-2xl font-bold text-gray-900">{stats.draft}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-sm text-gray-500">Complete</p>
            <p className="text-2xl font-bold text-amber-600">{stats.complete}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-sm text-gray-500">Approved</p>
            <p className="text-2xl font-bold text-purple-600">{stats.approved}</p>
            {stats.approved > 0 && (
              <button
                type="button"
                data-mark-all-paid
                onClick={() => setToMarkPaid({ ids: approvedParticipants.map((p) => p.id), asked: approvedParticipants.length })}
                className="mt-1 text-xs font-medium text-primary-600 hover:text-primary-700 underline underline-offset-2"
              >
                Mark {stats.approved === 1 ? 'as paid' : `all ${stats.approved} as paid`}
              </button>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-sm text-gray-500">Paid</p>
            <p className="text-2xl font-bold text-emerald-600">{stats.paid}</p>
          </CardContent>
        </Card>
      </div>

      {/* Financial Summary */}
      <Card>
        <CardContent className="p-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-gray-500">Total to Reimburse</p>
              <p className="text-2xl font-bold text-gray-900">
                {new Intl.NumberFormat('de-DE', {
                  style: 'currency',
                  currency: 'EUR',
                }).format(stats.totalAmount)}
              </p>
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-gray-500">
                <span title="Sum of all travel costs claimed, before any limits">
                  Requested (before limits):{' '}
                  <span className="font-medium text-gray-700">
                    {new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(stats.requestedTotal)}
                  </span>
                </span>
                <span title="If every participant received their maximum">
                  Maximum possible:{' '}
                  <span className="font-medium text-gray-700">
                    {new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(stats.maximumTotal)}
                  </span>
                </span>
              </div>
            </div>
            <div className="text-right">
              <div className="h-2 w-32 bg-gray-200 rounded-full overflow-hidden">
                <div
                  className="h-full bg-gradient-soft rounded-full"
                  style={{
                    width: `${stats.total > 0 ? (stats.paid / stats.total) * 100 : 0}%`,
                  }}
                />
              </div>
              <p className="text-sm text-gray-500 mt-1">
                {stats.paid} of {stats.total} paid
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Audit Archive Nudge */}
      {showAuditNudge && stats.total > 0 && stats.paid + stats.approved === stats.total && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-emerald-100 flex items-center justify-center flex-shrink-0">
                <Archive className="w-5 h-5 text-emerald-600" />
              </div>
              <div>
                <h3 className="font-semibold text-emerald-900">Project complete — save your audit archive</h3>
                <p className="text-emerald-800 text-sm mt-0.5">
                  All participants have been processed. Download a ZIP of all audit PDFs to keep a personal backup — national agencies can request Erasmus+ records for up to 7 years.
                </p>
                <button
                  className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium rounded-lg transition-colors disabled:opacity-60"
                  disabled={isDownloadingAuditZip}
                  onClick={async () => {
                    setIsDownloadingAuditZip(true);
                    try {
                      await organisationApi.exportAuditZip(projectId, project.name);
                      if (isPractice) markPracticeStep('AUDIT');
                    } catch (err) {
                      toast.error(err instanceof Error ? err.message : 'Failed to export audit ZIPs');
                    } finally {
                      setIsDownloadingAuditZip(false);
                    }
                  }}
                >
                  <Download className="w-4 h-4" />
                  {isDownloadingAuditZip ? 'Generating…' : 'Download Audit ZIPs'}
                </button>
              </div>
            </div>
            <button
              onClick={() => {
                localStorage.setItem(auditNudgeKey, 'dismissed');
                setShowAuditNudge(false);
              }}
              className="p-1 text-emerald-500 hover:text-emerald-700 rounded transition-colors flex-shrink-0"
              aria-label="Dismiss"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* When the AI builds the trips: said here, with the switch, instead of somewhere in Settings */}
      {!aiOpen && showAiNotice && (
        <div className="bg-blue-50 border border-blue-200 rounded-xl p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <Sparkles className="w-5 h-5 text-blue-600 flex-shrink-0 mt-0.5" />
              <div>
                <h3 className="font-medium text-blue-900">The AI builds the trips after the project ends</h3>
                <p className="text-sm text-blue-800 mt-1">
                  Participants can upload their tickets now. From {formatDate(project.endDate)} on, when the return tickets are in too, the AI
                  turns them into trips. Trying things out, or is everybody home already? You can open it now.
                </p>
                <button
                  onClick={() => openAiMutation.mutate()}
                  disabled={openAiMutation.isPending}
                  className="mt-2 text-sm font-medium text-blue-800 hover:text-blue-900 underline disabled:opacity-60"
                >
                  {openAiMutation.isPending ? 'Opening…' : 'Let the AI build trips now'}
                </button>
              </div>
            </div>
            <button
              onClick={() => {
                localStorage.setItem(aiNoticeKey, 'dismissed');
                setShowAiNotice(false);
              }}
              className="p-1 text-blue-500 hover:text-blue-700 rounded transition-colors flex-shrink-0"
              aria-label="Dismiss"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Actions & Search */}
      <div className="flex flex-wrap items-center gap-3">
        {isPractice && (
          <p className="text-sm text-gray-500">
            Your own participants go in a project of your own.{' '}
            <Link to="/org/dashboard" className="text-primary-600 hover:text-primary-700 font-medium">
              Go to your dashboard
            </Link>
          </p>
        )}
        {!isPractice && (
          <Button onClick={() => setShowAddModal(true)}>
            <UserPlus className="w-4 h-4 mr-2" />
            Add Participant
          </Button>
        )}
        {!isPractice && (
          <Button variant="secondary" onClick={() => setShowPasteModal(true)}>
            <ClipboardList className="w-4 h-4 mr-2" />
            Paste a list
          </Button>
        )}
        {!isPractice && (
          <Button variant="secondary" onClick={() => setShowImportModal(true)}>
            <Upload className="w-4 h-4 mr-2" />
            Import CSV
          </Button>
        )}
        <div className={clsx('relative group', isPractice && 'hidden')}>
          <a href="/Reimbursement_List_TEMPLATE.csv" download>
            <button
              type="button"
              className="inline-flex items-center justify-center font-medium transition-all duration-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-offset-2 bg-gray-100 text-gray-700 hover:bg-gray-200 active:scale-[0.98] focus:ring-gray-400 px-4 py-2 text-sm"
            >
              <Download className="w-4 h-4 mr-2" />
              Download Template
            </button>
          </a>
          <div className="absolute left-1/2 -translate-x-1/2 top-full mt-2 w-72 p-3 bg-gray-900 text-white text-xs rounded-lg shadow-lg opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all z-50 pointer-events-none">
            This is a CSV file you can open with Excel or Google Sheets. Copy-paste your participant data (first name, last name, email, country) into the template, then save/export as CSV. Upload it here and your participant list will appear automatically.
            <div className="absolute bottom-full left-1/2 -translate-x-1/2 border-4 border-transparent border-b-gray-900" />
          </div>
        </div>
        <div className="flex-1" />
        <div className="relative">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search participants..."
            className="pl-9 pr-3 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-transparent w-56"
          />
        </div>
        {selectedIds.length > 0 && (() => {
          // Determine which selected participants need magic links vs reminders
          const selectedParticipants = participants.filter((p) => selectedIds.includes(p.id));
          const needsMagicLink = selectedParticipants.filter((p) => !p.lastMagicLinkSentAt);
          const needsReminder = selectedParticipants.filter((p) => p.lastMagicLinkSentAt && p.status === 'DRAFT');
          const canBePaid = selectedParticipants.filter((p) => p.status === 'ADMIN_APPROVED');
          return (
            <>
              {canBePaid.length > 0 && (
                <Button
                  data-mark-selected-paid
                  onClick={() => setToMarkPaid({ ids: canBePaid.map((p) => p.id), asked: selectedParticipants.length })}
                  loading={markPaidMutation.isPending}
                >
                  <Euro className="w-4 h-4 mr-2" />
                  Mark as Paid ({canBePaid.length})
                </Button>
              )}
              {needsMagicLink.length > 0 && (
                <Button
                  variant="secondary"
                  onClick={() => {
                    const ids = needsMagicLink.map((p) => p.id);
                    withAmounts(ids, () => sendMagicLinksMutation.mutate(ids));
                  }}
                  loading={sendMagicLinksMutation.isPending}
                >
                  <Send className="w-4 h-4 mr-2" />
                  Send Magic Links ({needsMagicLink.length})
                </Button>
              )}
              {needsReminder.length > 0 && (
                <Button
                  variant="secondary"
                  onClick={() => {
                    const ids = needsReminder.map((p) => p.id);
                    withAmounts(ids, () => sendRemindersMutation.mutate(ids));
                  }}
                  loading={sendRemindersMutation.isPending}
                >
                  <Bell className="w-4 h-4 mr-2" />
                  Send Reminders ({needsReminder.length})
                </Button>
              )}
              <Button
                variant="danger"
                onClick={() => setShowBulkDeleteConfirm(true)}
                loading={bulkDeleteMutation.isPending}
              >
                <Trash2 className="w-4 h-4 mr-2" />
                Delete Selected ({selectedIds.length})
              </Button>
            </>
          );
        })()}
      </div>

      {/* Paste a list of participants */}
      <Modal isOpen={showPasteModal} onClose={() => setShowPasteModal(false)} title="Paste a list of participants" size="lg">
        <PasteParticipants projectId={projectId} onAdded={() => setShowPasteModal(false)} />
      </Modal>

      {/* Add Participant Modal */}
      <Modal
        isOpen={showAddModal}
        onClose={() => setShowAddModal(false)}
        title="Add Participant"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createParticipantMutation.mutate(newParticipant);
          }}
          className="space-y-4"
        >
          <div className="grid grid-cols-2 gap-4">
            <Input
              label="First Name"
              value={newParticipant.firstName}
              onChange={(e) => setNewParticipant(prev => ({ ...prev, firstName: e.target.value }))}
              required
            />
            <Input
              label="Last Name"
              value={newParticipant.lastName}
              onChange={(e) => setNewParticipant(prev => ({ ...prev, lastName: e.target.value }))}
              required
            />
          </div>
          <Input
            label="Email"
            type="email"
            value={newParticipant.email}
            onChange={(e) => setNewParticipant(prev => ({ ...prev, email: e.target.value }))}
            required
          />
          <Input
            label="Country"
            value={newParticipant.country}
            onChange={(e) => setNewParticipant(prev => ({ ...prev, country: e.target.value }))}
            placeholder="e.g., Poland, Germany, Spain..."
            required
          />
          <div className="flex justify-end gap-3 pt-4">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setShowAddModal(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              loading={createParticipantMutation.isPending}
            >
              Add Participant
            </Button>
          </div>
        </form>
      </Modal>

      {/* Participants Table */}
      {participants.length > 0 ? (
        <Card data-tour="participants">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="text-left text-xs font-semibold text-gray-500 uppercase tracking-wider bg-gray-50">
                  <th className="px-4 py-3">
                    <input
                      type="checkbox"
                      checked={selectedIds.length === participants.length && participants.length > 0}
                      onChange={toggleSelectAll}
                      className="rounded border-gray-300"
                    />
                  </th>
                  <SortHeader field="name">Name</SortHeader>
                  <SortHeader field="country">Country</SortHeader>
                  <SortHeader field="status">Status</SortHeader>
                  {disseminationEnabled && (
                    <th className="px-4 py-3 text-center">Dissem.</th>
                  )}
                  <SortHeader field="amount">Amount</SortHeader>
                  <th className="px-4 py-3">Email</th>
                  <th className="px-4 py-3"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {sortedParticipants.map((participant) => {
                  return (
                    <tr key={participant.id} className="hover:bg-gray-50">
                      <td className="px-4 py-3">
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(participant.id)}
                          onChange={() => toggleSelect(participant.id)}
                          className="rounded border-gray-300"
                        />
                      </td>
                      <td className="px-4 py-3">
                        <Link
                          to={`/org/participants/${participant.id}`}
                          className="font-medium text-gray-900 hover:text-primary-600"
                        >
                          {participant.firstName} {participant.lastName}
                        </Link>
                        {played?.participantId === participant.id && (
                          <a
                            href={`/reimbursement?token=${played.token}`}
                            className="ml-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-primary-100 text-primary-700 hover:bg-primary-200 transition-colors"
                            title={`You play ${participant.firstName}: open the page a participant sees`}
                          >
                            You play this one <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                        <p className="text-sm text-gray-500">{participant.email}</p>
                      </td>
                      <td className="px-4 py-3 text-gray-600">{participant.country}</td>
                      <td className="px-4 py-3">
                        <StatusBadge status={participant.status} />
                      </td>
                      {disseminationEnabled && (
                        <td className="px-4 py-3">
                          <div className="flex items-center justify-center gap-1">
                            {participant.disseminationStatus?.hasActivity && (
                              <div className="w-5 h-5 rounded-full bg-emerald-100 flex items-center justify-center" title="Has dissemination activity">
                                <Users className="w-3 h-3 text-emerald-600" />
                              </div>
                            )}
                            {participant.disseminationStatus?.hasSocialMedia && (
                              <div className="w-5 h-5 rounded-full bg-blue-100 flex items-center justify-center" title="Has social media post">
                                <Share2 className="w-3 h-3 text-blue-600" />
                              </div>
                            )}
                            {!participant.disseminationStatus?.hasActivity && !participant.disseminationStatus?.hasSocialMedia && (
                              <span className="text-gray-300">—</span>
                            )}
                          </div>
                        </td>
                      )}
                      <td className="px-4 py-3 text-gray-600">
                        {participant.noReimbursement
                          ? <span className="text-gray-400 italic" title={'The participant ticked "I don\'t need reimbursement"'}>Not needed</span>
                          : participant.reimbursementSummary
                          ? participant.reimbursementSummary.maxReimbursementAllowed === 0
                            ? <span className="text-gray-400 italic">Not set</span>
                            : new Intl.NumberFormat('de-DE', {
                                style: 'currency',
                                currency: 'EUR',
                              }).format(participant.reimbursementSummary.amountToReimburse)
                          : '—'}
                      </td>
                      <td className="px-4 py-3">
                        {participant.lastMagicLinkSentAt && participant.status === 'DRAFT' ? (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              withAmounts([participant.id], () => {
                                organisationApi.sendReminder(participant.id).then((result) => {
                                  if (!showEmailInstead(result)) toast.success(`Reminder sent to ${participant.firstName}`);
                                }).catch(() => {
                                  toast.error('Failed to send reminder');
                                });
                              });
                            }}
                            className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 bg-amber-50 hover:bg-amber-100 px-2.5 py-1 rounded-full transition-colors"
                            title={`Last email: ${formatDate(participant.lastMagicLinkSentAt)}`}
                          >
                            <Bell className="w-3 h-3" />
                            Remind
                          </button>
                        ) : !participant.lastMagicLinkSentAt ? (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              withAmounts([participant.id], () => {
                                organisationApi.sendMagicLink(participant.id).then((result) => {
                                  if (!showEmailInstead(result)) toast.success(`Magic link sent to ${participant.firstName}`);
                                  queryClient.invalidateQueries({ queryKey: ['org-participants'] });
                                  queryClient.invalidateQueries({ queryKey: ['org-dashboard'] });
                                }).catch((err: unknown) => {
                                  toast.error(err instanceof Error && err.message ? err.message : 'Failed to send magic link', { duration: 8000 });
                                });
                              });
                            }}
                            className="inline-flex items-center gap-1 text-xs font-medium text-primary-700 bg-primary-50 hover:bg-primary-100 px-2.5 py-1 rounded-full transition-colors"
                          >
                            <Send className="w-3 h-3" />
                            Send Link
                          </button>
                        ) : (
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs text-gray-400">
                              {formatDate(participant.lastMagicLinkSentAt)}
                            </span>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                withAmounts([participant.id], () => {
                                  organisationApi.sendMagicLink(participant.id).then((result) => {
                                    if (!showEmailInstead(result)) toast.success(`Magic link resent to ${participant.firstName}`);
                                    queryClient.invalidateQueries({ queryKey: ['org-participants'] });
                                  }).catch((err: unknown) => {
                                    toast.error(err instanceof Error && err.message ? err.message : 'Failed to resend magic link', { duration: 8000 });
                                  });
                                });
                              }}
                              className="inline-flex items-center gap-1 text-xs font-medium text-gray-500 hover:text-primary-700 hover:bg-primary-50 px-1.5 py-0.5 rounded transition-colors"
                              title="Resend magic link"
                            >
                              <Send className="w-3 h-3" />
                              Resend
                            </button>
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <Link
                            to={`/org/participants/${participant.id}`}
                            className="text-primary-600 hover:text-primary-700 text-sm font-medium"
                          >
                            View
                          </Link>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setShowDeleteConfirm(participant.id);
                            }}
                            className="p-1 text-gray-400 hover:text-red-600 rounded transition-colors"
                            title="Delete participant"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      ) : (
        <Card>
          <CardContent className="py-12 text-center">
            <Users className="w-12 h-12 text-gray-300 mx-auto mb-4" />
            <h3 className="text-lg font-semibold text-gray-900 mb-2">No participants yet</h3>
            <p className="text-gray-500 mb-4">Paste your list, add them one by one, or import a CSV file</p>
            <div className="flex justify-center gap-3 flex-wrap">
              <Button onClick={() => setShowPasteModal(true)}>
                <ClipboardList className="w-4 h-4 mr-2" />
                Paste a list
              </Button>
              <Button variant="secondary" onClick={() => setShowAddModal(true)}>
                <UserPlus className="w-4 h-4 mr-2" />
                Add Participant
              </Button>
              <Button variant="secondary" onClick={() => setShowImportModal(true)}>
                <Upload className="w-4 h-4 mr-2" />
                Import CSV
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Import Modal */}
      <ImportModal
        isOpen={showImportModal}
        onClose={() => setShowImportModal(false)}
        projectId={projectId}
      />

      {/* Delete Confirmation Modal */}
      <Modal
        isOpen={!!showDeleteConfirm}
        onClose={() => setShowDeleteConfirm(null)}
        title="Delete Participant"
      >
        <div className="space-y-4">
          <p className="text-gray-600">
            Are you sure you want to delete this participant? This will permanently remove all their data, uploaded documents, and reimbursement records. This action cannot be undone.
          </p>
          <div className="flex justify-end gap-3 pt-4">
            <Button variant="secondary" onClick={() => setShowDeleteConfirm(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={() => showDeleteConfirm && deleteParticipantMutation.mutate(showDeleteConfirm)}
              loading={deleteParticipantMutation.isPending}
            >
              <Trash2 className="w-4 h-4 mr-2" />
              Delete
            </Button>
          </div>
        </div>
      </Modal>

      {/* Mark several as paid: asks once, with names and the total */}
      {toMarkPaid && (
        <MarkPaidModal
          people={participants
            .filter((p) => toMarkPaid.ids.includes(p.id))
            .map((p) => ({ id: p.id, name: `${p.firstName} ${p.lastName}`, amountEur: p.reimbursementSummary?.amountToReimburse || 0 }))}
          leftOut={toMarkPaid.asked - toMarkPaid.ids.length}
          loading={markPaidMutation.isPending}
          onConfirm={() => markPaidMutation.mutate(toMarkPaid.ids)}
          onClose={() => setToMarkPaid(null)}
        />
      )}

      {/* Bulk Delete Confirmation Modal */}
      <Modal
        isOpen={showBulkDeleteConfirm}
        onClose={() => setShowBulkDeleteConfirm(false)}
        title="Delete Selected Participants"
      >
        <div className="space-y-4">
          <p className="text-gray-600">
            Are you sure you want to delete {selectedIds.length} selected participant{selectedIds.length !== 1 ? 's' : ''}? This will permanently remove all their data, uploaded documents, and reimbursement records. This action cannot be undone.
          </p>
          <div className="flex justify-end gap-3 pt-4">
            <Button variant="secondary" onClick={() => setShowBulkDeleteConfirm(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={() => bulkDeleteMutation.mutate(selectedIds)}
              loading={bulkDeleteMutation.isPending}
            >
              <Trash2 className="w-4 h-4 mr-2" />
              Delete {selectedIds.length} Participant{selectedIds.length !== 1 ? 's' : ''}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Missing maximum amounts are filled in right here; what was asked for happens afterwards */}
      {amountsNeeded && (
        <SetAmountsModal
          projectId={projectId}
          countries={amountsNeeded.countries}
          saveLabel={amountsNeeded.saveLabel}
          onClose={() => setAmountsNeeded(null)}
          onSaved={() => {
            const then = amountsNeeded.then;
            setAmountsNeeded(null);
            if (then) then();
            else toast.success('Maximum amounts saved');
          }}
        />
      )}
    </div>
  );
}

function ImportModal({ isOpen, onClose, projectId }: { isOpen: boolean; onClose: () => void; projectId: string }) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [step, setStep] = useState<'upload' | 'preview'>('upload');
  const queryClient = useQueryClient();

  const previewMutation = useMutation({
    mutationFn: (file: File) => organisationApi.previewImport(projectId, file),
    onSuccess: (data) => {
      setPreview(data);
      setStep('preview');
    },
    onError: (err: Error) => {
      toast.error(err.message || 'Failed to read the CSV file');
    },
  });

  const importMutation = useMutation({
    mutationFn: (file: File) => organisationApi.importParticipants(projectId, file),
    onSuccess: (data) => {
      toast.success(`Imported ${data.created} participant${data.created === 1 ? '' : 's'}`);
      queryClient.invalidateQueries({ queryKey: ['org-participants'] });
      queryClient.invalidateQueries({ queryKey: ['org-country-limits'] });
      handleClose();
    },
    onError: (err: Error) => {
      toast.error(err.message || 'Failed to import participants');
    },
  });

  const onDrop = useCallback((acceptedFiles: File[]) => {
    const file = acceptedFiles[0];
    if (file) {
      setFile(file);
      previewMutation.mutate(file);
    }
  }, []);

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    // Excel saves "Unicode text" as .txt and some tools use .tsv; the parser reads all of them
    accept: { 'text/csv': ['.csv'], 'text/tab-separated-values': ['.tsv'], 'text/plain': ['.txt'] },
    maxFiles: 1,
    onDropRejected: (rejections) => {
      const name = rejections[0]?.file?.name || '';
      toast.error(
        /\.xlsx?$/i.test(name)
          ? 'This is an Excel workbook. In Excel choose File → Save as → CSV, then upload that file.'
          : 'Please upload a CSV file.'
      );
    },
  });

  const remaining = preview?.remainingSlots ?? null;
  const overCapacity = !!preview && remaining !== null && preview.totalRows > remaining;

  const handleClose = () => {
    setFile(null);
    setPreview(null);
    setStep('upload');
    onClose();
  };

  return (
    <Modal isOpen={isOpen} onClose={handleClose} title="Import Participants" size="lg">
      {step === 'upload' && (
        <div className="space-y-6">
          <div
            {...getRootProps()}
            className={clsx(
              'dropzone',
              isDragActive && 'active'
            )}
          >
            <input {...getInputProps()} />
            <Upload className="w-12 h-12 text-gray-400 mx-auto mb-4" />
            <p className="text-gray-600">
              {isDragActive
                ? 'Drop the CSV file here'
                : 'Drag and drop a CSV file, or click to select'}
            </p>
            <p className="text-sm text-gray-400 mt-2">
              Required columns: first_name, last_name, email, country
            </p>
            <p className="text-xs text-gray-400 mt-1">
              Files saved by Excel or Google Sheets work, with commas or semicolons and column names in your own language.
            </p>
          </div>

          <div className="p-4 bg-gray-50 rounded-xl">
            <h4 className="font-medium text-gray-900 mb-2">CSV Format Example</h4>
            <code className="text-xs text-gray-600 block whitespace-pre">
              first_name,last_name,email,country{'\n'}
              Anna,Smith,anna@example.com,Poland{'\n'}
              Jan,Kowalski,jan@example.com,Germany
            </code>
          </div>
        </div>
      )}

      {step === 'preview' && preview && (
        <div className="space-y-6">
          {preview.totalRows > 0 ? (
            <div className="p-4 bg-emerald-50 rounded-xl">
              <p className="text-emerald-700">
                Found {preview.totalRows} {preview.alreadyInProject ? 'new ' : ''}participant{preview.totalRows === 1 ? '' : 's'} to import
              </p>
              {!!preview.alreadyInProject && (
                <p className="text-sm text-emerald-700/80 mt-1">
                  {preview.alreadyInProject} {preview.alreadyInProject === 1 ? 'person is' : 'people are'} already in this project and will be skipped.
                </p>
              )}
            </div>
          ) : (
            <div className="p-4 bg-red-50 border border-red-100 rounded-xl text-sm text-red-800">
              <p className="font-medium">No participants could be imported from this file.</p>
              {preview.missingColumns && preview.missingColumns.length > 0 ? (
                <p className="mt-1">
                  No column found for {preview.missingColumns.join(', ')}.
                  {preview.columns.length > 0 && <> Columns in your file: {preview.columns.join(', ')}.</>}{' '}
                  Rename them to first_name, last_name, email and country, or start from the template.
                </p>
              ) : preview.alreadyInProject ? (
                <p className="mt-1">Everyone in this file is already in the project.</p>
              ) : (
                <p className="mt-1">No row has a first name, last name, email and country filled in.</p>
              )}
            </div>
          )}

          {overCapacity && (
            <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl text-sm text-amber-800">
              {preview.isTestProject
                ? `Your free project has room for ${remaining} more participant${remaining === 1 ? '' : 's'}. Remove some rows, or upgrade the project with a credit to add more.`
                : `This project has room for ${remaining} more participant${remaining === 1 ? '' : 's'}. Expand the capacity with a credit, or remove some rows.`}
            </div>
          )}

          {!!preview.skippedCount && preview.skippedCount > 0 && (
            <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl text-sm text-amber-800">
              <p className="font-medium">
                {preview.skippedCount} row{preview.skippedCount === 1 ? '' : 's'} skipped
              </p>
              <ul className="mt-1 space-y-0.5">
                {(preview.skipped || []).map((s) => (
                  <li key={s.row}>Row {s.row}: {s.reason}</li>
                ))}
              </ul>
              {preview.skippedCount > (preview.skipped?.length || 0) && (
                <p className="mt-1 text-amber-700">…and {preview.skippedCount - (preview.skipped?.length || 0)} more</p>
              )}
            </div>
          )}

          {preview.totalRows > 0 && (
          <div className="overflow-x-auto max-h-64">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 sticky top-0">
                <tr>
                  <th className="px-3 py-2 text-left font-medium text-gray-500">First Name</th>
                  <th className="px-3 py-2 text-left font-medium text-gray-500">Last Name</th>
                  <th className="px-3 py-2 text-left font-medium text-gray-500">Email</th>
                  <th className="px-3 py-2 text-left font-medium text-gray-500">Country</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {preview.preview.map((row, i) => (
                  <tr key={i}>
                    <td className="px-3 py-2">{row.firstName}</td>
                    <td className="px-3 py-2">{row.lastName}</td>
                    <td className="px-3 py-2">{row.email}</td>
                    <td className="px-3 py-2">{row.country}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          )}

          {preview.totalRows > 10 && (
            <p className="text-sm text-gray-500">
              Showing first 10 of {preview.totalRows} rows
            </p>
          )}

          <div className="flex justify-end gap-3 pt-4 border-t border-gray-100">
            <Button variant="secondary" onClick={() => setStep('upload')}>
              Back
            </Button>
            <Button
              onClick={() => file && importMutation.mutate(file)}
              loading={importMutation.isPending}
              disabled={preview.totalRows === 0 || overCapacity}
            >
              Import {preview.totalRows} Participant{preview.totalRows === 1 ? '' : 's'}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}

function SettingsTab({
  project,
  projectId,
  countryLimits,
  participantCountByCountry,
  hasParticipants,
  approvedCount,
  onDelete,
  isDeleting,
}: {
  project: any;
  projectId: string;
  countryLimits: any[];
  participantCountByCountry: Record<string, number>;
  hasParticipants: boolean;
  approvedCount: number;
  onDelete: () => void;
  isDeleting: boolean;
}) {
  const queryClient = useQueryClient();
  const editLocked = approvedCount >= 2;

  // Project detail edit state
  const [editName, setEditName] = useState(project.name);
  const [editCountry, setEditCountry] = useState(project.country);
  const [editVenueAddress, setEditVenueAddress] = useState(project.venueAddress || '');
  const [editStartDate, setEditStartDate] = useState(project.startDate ? project.startDate.slice(0, 10) : '');
  const [editEndDate, setEditEndDate] = useState(project.endDate ? project.endDate.slice(0, 10) : '');

  const updateProjectMutation = useMutation({
    mutationFn: () => organisationApi.updateProject(projectId, {
      name: editName,
      country: editCountry,
      venueAddress: editVenueAddress,
      startDate: editStartDate,
      endDate: editEndDate,
    }),
    onSuccess: () => {
      toast.success('Project details updated');
      queryClient.invalidateQueries({ queryKey: ['org-project', projectId] });
      queryClient.invalidateQueries({ queryKey: ['org-dashboard'] });
    },
    onError: (err: Error) => {
      toast.error(err.message || 'Failed to update project');
    },
  });

  const upgradeFromTestMutation = useMutation({
    mutationFn: () => organisationApi.upgradeTestProject(projectId),
    onSuccess: () => {
      toast.success('Project upgraded: it now has room for 60 participants.');
      queryClient.invalidateQueries({ queryKey: ['org-project', projectId] });
      queryClient.invalidateQueries({ queryKey: ['org-dashboard'] });
    },
    onError: (err: Error) => {
      toast.error(err.message || 'Failed to upgrade project');
    },
  });

  const updateLimitMutation = useMutation({
    mutationFn: ({ country, amount, greenTravel }: { country: string; amount: number; greenTravel: boolean }) =>
      organisationApi.setCountryLimit(projectId, { country, maxReimbursementAmount: amount, greenTravel }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['org-country-limits', projectId] });
      // Payable amounts are recalculated server-side, so refresh the totals too
      queryClient.invalidateQueries({ queryKey: ['org-participants', projectId] });
    },
    onError: () => {
      toast.error('Failed to update country limit');
    },
  });

  const deleteLimitMutation = useMutation({
    mutationFn: (country: string) => organisationApi.deleteCountryLimit(projectId, country),
    onSuccess: () => {
      toast.success('Country removed');
      queryClient.invalidateQueries({ queryKey: ['org-country-limits', projectId] });
    },
    onError: (err: Error) => {
      toast.error(err.message || 'Failed to remove country');
    },
  });

  const toggleGreenTravel = (limit: any) => {
    updateLimitMutation.mutate({
      country: limit.country,
      amount: limit.maxReimbursementAmount,
      greenTravel: !limit.greenTravel,
    });
  };

  return (
    <div className="space-y-8">
    <section className="grid grid-cols-1 lg:grid-cols-2 gap-6" aria-label="The basics">
      {/* Project Details Edit */}
      <Card className="lg:col-span-2">
        <CardHeader>
          <div className="flex items-start justify-between">
            <div>
              <h3 className="font-semibold text-gray-900">Project Details</h3>
              <p className="text-sm text-gray-500 mt-1">Edit the basic information for this project.</p>
            </div>
            {editLocked && (
              <span className="text-xs bg-amber-100 text-amber-700 px-2 py-1 rounded-lg">
                Locked — 2+ participants approved
              </span>
            )}
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <Input
                label="Project Name"
                value={editName}
                onChange={e => setEditName(e.target.value)}
                disabled={editLocked}
              />
            </div>
            <Input
              label="Country / Location"
              value={editCountry}
              onChange={e => setEditCountry(e.target.value)}
              disabled={editLocked}
            />
            <Input
              label="Venue Address"
              value={editVenueAddress}
              onChange={e => setEditVenueAddress(e.target.value)}
              disabled={editLocked}
            />
            <Input
              label="Start Date"
              type="date"
              value={editStartDate}
              onChange={e => setEditStartDate(e.target.value)}
              disabled={editLocked}
            />
            <Input
              label="End Date"
              type="date"
              value={editEndDate}
              onChange={e => setEditEndDate(e.target.value)}
              disabled={editLocked}
            />
          </div>
          {!editLocked && (
            <div className="mt-4 flex justify-end">
              <Button
                onClick={() => updateProjectMutation.mutate()}
                loading={updateProjectMutation.isPending}
                disabled={!editName.trim() || !editCountry.trim()}
              >
                Save Changes
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Country Limits - only show if there are participants */}
      {hasParticipants && countryLimits.length > 0 && (
        <Card className="lg:col-span-2">
          <CardHeader>
            <div>
              <h3 className="font-semibold text-gray-900">Country Reimbursement Limits</h3>
              <p className="text-sm text-gray-500 mt-1">
                Maximum reimbursement amounts per sending country
              </p>
            </div>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              {countryLimits.map((limit) => (
                <CountryLimitRow
                  key={limit.id}
                  limit={limit}
                  participantCount={participantCountByCountry[limit.country] || 0}
                  onSaveAmount={(amount) =>
                    updateLimitMutation.mutate({
                      country: limit.country,
                      amount,
                      greenTravel: limit.greenTravel || false,
                    })
                  }
                  onToggleGreen={() => toggleGreenTravel(limit)}
                  onDelete={() => {
                    if (confirm(`Remove ${limit.country} from this project's country limits?`)) {
                      deleteLimitMutation.mutate(limit.country);
                    }
                  }}
                />
              ))}
            </div>
          </CardContent>
        </Card>
      )}

    </section>

    {/* Rules and options: each has a sensible default and says what is chosen now; opened to change it */}
    <section className="space-y-3" aria-label="Rules and options">
      <div>
        <h2 className="text-lg font-semibold text-gray-900">Rules and options</h2>
        <p className="text-sm text-gray-500">They start with a sensible choice. Each line says what is chosen now; open it to change it.</p>
      </div>

      {/* Communication with participants (emails + participant page) */}
      <FoldedSetting title="What participants are told" summary={communicationSummary(project)}>
        <ParticipantCommunicationCard project={project} projectId={projectId} />
      </FoldedSetting>

      {/* Feature Settings */}
      <FoldedSetting title="Rules for trips and declarations" summary={rulesSummary(project)}>
        <FeatureSettingsCard project={project} projectId={projectId} />
      </FoldedSetting>

      {/* Exchange Rate Settings */}
      <FoldedSetting title="Exchange rates" summary={exchangeRateSummary(project)}>
        <ExchangeRateSettingsCard project={project} projectId={projectId} />
      </FoldedSetting>

      {/* Upgrade the free project */}
      {project.isTestProject && (
        <FoldedSetting title="Room for more participants" summary={`Free project: up to ${project.maxParticipants || 10} participants`}>
        <Card className="lg:col-span-2 border-emerald-200">
          <CardHeader>
            <h3 className="font-semibold text-emerald-800">Upgrade to Full Project</h3>
          </CardHeader>
          <CardContent>
            <p className="text-gray-600 mb-4">
              This project is free for up to {project.maxParticipants || 10} participants.
              Use 1 credit to turn it into a full project with room for 60 participants.
              You can purchase credits on the{' '}
              <Link to="/org/billing" className="text-primary-600 hover:text-primary-700 underline font-medium">
                Billing page
              </Link>
              {' '}first if needed.
            </p>
            <Button
              onClick={() => {
                if (window.confirm('Upgrade this free project to a full project? This uses 1 credit and gives you room for 60 participants.')) {
                  upgradeFromTestMutation.mutate();
                }
              }}
              loading={upgradeFromTestMutation.isPending}
            >
              Upgrade to Full Project (1 credit)
            </Button>
          </CardContent>
        </Card>
        </FoldedSetting>
      )}

      {/* Danger Zone */}
      <FoldedSetting title="Delete this project" summary="Removes the project with its participants and their files, for good" danger>
      <Card>
        <CardHeader>
          <h3 className="font-semibold text-red-600">Danger Zone</h3>
        </CardHeader>
        <CardContent>
          <p className="text-gray-600 mb-4">
            Deleting this project will permanently remove all participant data,
            uploaded documents, and reimbursement records. This action cannot be undone.
          </p>
          <Button variant="danger" onClick={onDelete} loading={isDeleting}>
            <Trash2 className="w-4 h-4 mr-2" />
            Delete Project
          </Button>
        </CardContent>
      </Card>
      </FoldedSetting>
    </section>
    </div>
  );
}

/**
 * A group of settings that is folded away: one line with what is chosen now. Opened, it shows
 * the settings themselves.
 */
function FoldedSetting({ title, summary, danger = false, children }: { title: string; summary: string; danger?: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div data-folded-setting={title}>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className={clsx(
          'w-full flex items-center justify-between gap-4 px-5 py-4 bg-white shadow-card text-left transition-colors hover:bg-gray-50',
          open ? 'rounded-t-2xl border-b border-gray-100' : 'rounded-2xl'
        )}
      >
        <span className="min-w-0">
          <span className={clsx('block font-semibold', danger ? 'text-red-600' : 'text-gray-900')}>{title}</span>
          {!open && <span className="block text-sm text-gray-500 mt-0.5">{summary}</span>}
        </span>
        <span className="flex items-center gap-1 text-sm font-medium text-primary-600 flex-shrink-0">
          {open ? 'Close' : 'Change'}
          <ChevronDown className={clsx('w-4 h-4 transition-transform', open && 'rotate-180')} />
        </span>
      </button>
      {open && <div className="[&>*]:rounded-t-none">{children}</div>}
    </div>
  );
}

/** What participants are told beyond the standard emails, in one line */
function communicationSummary(project: any): string {
  const parts: string[] = [];
  if (project.participantInstructions?.trim()) parts.push('Your own instructions');
  if (project.documentDeadline) parts.push(`deadline ${formatDate(project.documentDeadline)}`);
  if (project.contactEmail?.trim() || project.contactPhone?.trim()) parts.push(`questions to ${project.contactEmail?.trim() || project.contactPhone?.trim()}`);
  return parts.length ? parts.join(' · ') : 'The standard emails, without instructions, deadline or contact of your own';
}

/** The rules for trips and declarations as they are set now, in one line */
function rulesSummary(project: any): string {
  const ended = !!project.endDate && new Date() >= new Date(project.endDate);
  return [
    ended || project.aiAnalysisUnlocked ? 'The AI builds trips now' : 'The AI builds trips after the project ends',
    project.requireGreenTravelDeclaration ? 'green travellers sign a declaration' : 'no green travel declaration',
    project.requireAirlineDeclaration ? 'a missing boarding pass needs the airline\'s declaration' : 'a declaration on honour is accepted for a missing boarding pass',
    `car travel €${Number(project.carRatePerKm ?? 0.22).toFixed(2)} per km`,
    project.disseminationEnabled ? 'dissemination on' : 'dissemination off',
  ].join(' · ');
}

/** How other currencies become euro, in one line */
function exchangeRateSummary(project: any): string {
  if (project.exchangeRateMode === 'PROJECT_END_DATE') return 'The official rate of the project\'s end date, one per currency';
  if (project.exchangeRateMode === 'MANUAL_DATE') {
    return `The official rate of ${project.exchangeRateManualDate ? formatDate(project.exchangeRateManualDate) : 'a date you choose'}, one per currency`;
  }
  return 'The official rate of the month each ticket was bought';
}

/**
 * Instructions, document deadline and contact details that are shown in the
 * invitation / reminder / project-ended emails and on the participant page.
 * Each field saves on blur (same pattern as the car travel rate).
 */
function ParticipantCommunicationCard({ project, projectId }: { project: any; projectId: string }) {
  const queryClient = useQueryClient();
  const [instructions, setInstructions] = useState<string>(project.participantInstructions || '');
  const [deadline, setDeadline] = useState<string>(project.documentDeadline ? String(project.documentDeadline).slice(0, 10) : '');
  const [contactEmail, setContactEmail] = useState<string>(project.contactEmail || '');
  const [contactPhone, setContactPhone] = useState<string>(project.contactPhone || '');

  const saveMutation = useMutation({
    mutationFn: (data: Partial<CreateOrgProjectData>) => organisationApi.updateProject(projectId, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['org-project', projectId] });
      toast.success('Participant communication updated');
    },
    onError: () => toast.error('Failed to save'),
  });

  const saveIfChanged = (field: 'participantInstructions' | 'documentDeadline' | 'contactEmail' | 'contactPhone', value: string) => {
    const current = field === 'documentDeadline'
      ? (project.documentDeadline ? String(project.documentDeadline).slice(0, 10) : '')
      : (project[field] || '');
    if (value.trim() === current) return;
    saveMutation.mutate({ [field]: value.trim() === '' ? null : value.trim() });
  };

  return (
    <Card>
      <CardHeader>
        <div>
          <h3 className="font-semibold text-gray-900">Communication with participants</h3>
          <p className="text-sm text-gray-500 mt-1">
            Shown in the invitation, reminder and project-ended emails and on the participant page. Emails are sent as
            "{'{'}your organisation{'}'} via EasyReimburse" and replies go to your organisation email.
          </p>
        </div>
      </CardHeader>
      <CardContent>
        <div className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Instructions for participants</label>
            <textarea
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              onBlur={() => saveIfChanged('participantInstructions', instructions)}
              rows={4}
              placeholder="e.g. Please upload your boarding passes as separate files. Only travel between your home and the venue is reimbursed."
              className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-primary-400 focus:ring-2 focus:ring-primary-100 transition-all text-sm"
              disabled={saveMutation.isPending}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Input
              label="Document deadline"
              type="date"
              value={deadline}
              onChange={(e) => setDeadline(e.target.value)}
              onBlur={() => saveIfChanged('documentDeadline', deadline)}
              disabled={saveMutation.isPending}
            />
            <Input
              label="Contact email"
              type="email"
              value={contactEmail}
              onChange={(e) => setContactEmail(e.target.value)}
              onBlur={() => saveIfChanged('contactEmail', contactEmail)}
              placeholder="questions@your-org.eu"
              disabled={saveMutation.isPending}
            />
            <Input
              label="Contact phone"
              type="tel"
              value={contactPhone}
              onChange={(e) => setContactPhone(e.target.value)}
              onBlur={() => saveIfChanged('contactPhone', contactPhone)}
              placeholder="+31 6 1234 5678"
              disabled={saveMutation.isPending}
            />
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

const GREEN_TRAVEL_RULES: { value: GreenTravelExtraMode; label: string; help: string }[] = [
  {
    value: 'MANUAL',
    label: 'I decide the amount per participant',
    help: "You type the food and accommodation amounts on each green traveller's page.",
  },
  {
    value: 'RECEIPTS',
    label: 'Receipts, up to a limit',
    help: 'Food receipts from every travel day count, also the first or last project day if they travel then, up to your limit per day. Hotel receipts count for the nights outside the project, up to your limit per night.',
  },
  {
    value: 'FIXED',
    label: 'Fixed amount per extra day',
    help: 'A set amount per extra travel day for food and per extra night for accommodation. No receipts needed.',
  },
];

/** How the green travel extra is worked out for green travellers (food per day, accommodation per night) */
function GreenTravelRuleSetting({
  project,
  saving,
  onSave,
}: {
  project: { greenTravelExtraMode?: GreenTravelExtraMode; greenTravelFoodPerDayEur?: number | null; greenTravelAccommodationPerNightEur?: number | null };
  saving: boolean;
  onSave: (data: Partial<CreateOrgProjectData>) => void;
}) {
  const mode: GreenTravelExtraMode = project.greenTravelExtraMode || 'MANUAL';
  const asText = (n: number | null | undefined) => (n != null ? String(n) : '');
  const [food, setFood] = useState(asText(project.greenTravelFoodPerDayEur));
  const [night, setNight] = useState(asText(project.greenTravelAccommodationPerNightEur));
  useEffect(() => setFood(asText(project.greenTravelFoodPerDayEur)), [project.greenTravelFoodPerDayEur]);
  useEffect(() => setNight(asText(project.greenTravelAccommodationPerNightEur)), [project.greenTravelAccommodationPerNightEur]);

  const saveLimit = (field: 'greenTravelFoodPerDayEur' | 'greenTravelAccommodationPerNightEur', text: string) => {
    const value = text.trim() === '' ? null : parseFloat(text.replace(',', '.'));
    if (value != null && (isNaN(value) || value < 0)) {
      toast.error('Please enter an amount of 0 or more');
      return;
    }
    if (value !== (project[field] ?? null)) onSave({ [field]: value });
  };

  return (
    <div className="p-3 bg-gray-50 rounded-xl">
      <p className="font-medium text-gray-900">Green travel extra</p>
      <p className="text-sm text-gray-500 mt-0.5">
        Food and accommodation for green travellers' longer journeys to and from the project. Whichever you choose, you
        still check and save the amounts on each participant's page.
      </p>
      <div className="mt-3 space-y-2">
        {GREEN_TRAVEL_RULES.map((rule) => (
          <label key={rule.value} className="flex items-start gap-2 cursor-pointer">
            <input
              type="radio"
              name="green-travel-extra-mode"
              checked={mode === rule.value}
              onChange={() => onSave({ greenTravelExtraMode: rule.value })}
              disabled={saving}
              className="mt-1 text-primary-600 focus:ring-primary-500"
            />
            <span>
              <span className="block text-sm font-medium text-gray-900">{rule.label}</span>
              <span className="block text-xs text-gray-500">{rule.help}</span>
            </span>
          </label>
        ))}
      </div>
      {mode !== 'MANUAL' && (
        <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input
            label={mode === 'RECEIPTS' ? 'Food: up to € per travel day' : 'Food: € per extra travel day'}
            type="number"
            min="0"
            step="0.01"
            inputMode="decimal"
            value={food}
            onChange={(e) => setFood(e.target.value)}
            onBlur={() => saveLimit('greenTravelFoodPerDayEur', food)}
            placeholder="e.g. 40"
            disabled={saving}
          />
          <Input
            label={mode === 'RECEIPTS' ? 'Accommodation: up to € per extra night' : 'Accommodation: € per extra night'}
            type="number"
            min="0"
            step="0.01"
            inputMode="decimal"
            value={night}
            onChange={(e) => setNight(e.target.value)}
            onBlur={() => saveLimit('greenTravelAccommodationPerNightEur', night)}
            placeholder="e.g. 35"
            disabled={saving}
          />
        </div>
      )}
    </div>
  );
}

function FeatureSettingsCard({ project, projectId }: { project: any; projectId: string }) {
  const queryClient = useQueryClient();
  const [carRate, setCarRate] = useState<string>(String(project.carRatePerKm || 0.22));

  const updateProjectMutation = useMutation({
    mutationFn: (data: Partial<CreateOrgProjectData>) => organisationApi.updateProject(projectId, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['org-project', projectId] });
      toast.success('Project settings updated');
    },
    onError: () => {
      toast.error('Failed to update project settings');
    },
  });

  // AI analysis is automatically open once the project end date has passed.
  const projectEnded = !!project.endDate && new Date() >= new Date(project.endDate);
  const aiOpen = projectEnded || !!project.aiAnalysisUnlocked;

  const notifyEndedMutation = useMutation({
    mutationFn: () => organisationApi.notifyProjectEnded(projectId),
    onSuccess: (data) => {
      toast.success(`"Build your trips" email sent to ${data.sent} participant(s)`);
    },
    onError: (err: Error) => {
      toast.error(err.message || 'Failed to send emails');
    },
  });

  const handleCarRateBlur = () => {
    const rate = parseFloat(carRate);
    if (!isNaN(rate) && rate >= 0 && rate !== project.carRatePerKm) {
      updateProjectMutation.mutate({ carRatePerKm: rate });
    }
  };

  return (
    <Card>
      <CardHeader>
        <h3 className="font-semibold text-gray-900">Feature Settings</h3>
      </CardHeader>
      <CardContent>
        <div className="space-y-4">
          <label className="flex items-center justify-between p-3 bg-gray-50 rounded-xl">
            <div>
              <p className="font-medium text-gray-900">Dissemination Activities</p>
              <p className="text-sm text-gray-500 mt-0.5">
                Allow participants to upload dissemination activities and social media posts
              </p>
            </div>
            <input
              type="checkbox"
              checked={project.disseminationEnabled || false}
              onChange={(e) =>
                updateProjectMutation.mutate({ disseminationEnabled: e.target.checked })
              }
              disabled={updateProjectMutation.isPending}
              className="rounded border-gray-300 w-5 h-5 text-primary-600 focus:ring-primary-500"
            />
          </label>

          <label className="flex items-center justify-between p-3 bg-gray-50 rounded-xl">
            <div className="pr-4">
              <p className="font-medium text-gray-900">Open AI analysis early</p>
              <p className="text-sm text-gray-500 mt-0.5">
                {projectEnded
                  ? 'The project has ended — participants can already build their trips with AI.'
                  : 'By default participants can only build their trips after the project end date. Enable this to let them start the AI analysis now.'}
              </p>
            </div>
            <input
              type="checkbox"
              checked={aiOpen}
              onChange={(e) =>
                updateProjectMutation.mutate({ aiAnalysisUnlocked: e.target.checked })
              }
              disabled={updateProjectMutation.isPending || projectEnded}
              className="rounded border-gray-300 w-5 h-5 text-primary-600 focus:ring-primary-500 disabled:opacity-50"
            />
          </label>

          <label className="flex items-center justify-between p-3 bg-gray-50 rounded-xl">
            <div className="pr-4">
              <p className="font-medium text-gray-900">Green travel declaration</p>
              <p className="text-sm text-gray-500 mt-0.5">
                Green-travel participants sign a declaration on honour (with their trip list) when they submit. The
                signed PDF is added to their documents and the audit file.
              </p>
            </div>
            <input
              type="checkbox"
              checked={project.requireGreenTravelDeclaration || false}
              onChange={(e) => updateProjectMutation.mutate({ requireGreenTravelDeclaration: e.target.checked })}
              disabled={updateProjectMutation.isPending}
              className="rounded border-gray-300 w-5 h-5 text-primary-600 focus:ring-primary-500"
            />
          </label>

          <GreenTravelRuleSetting
            project={project}
            saving={updateProjectMutation.isPending}
            onSave={(data) => updateProjectMutation.mutate(data)}
          />

          <label className="flex items-center justify-between p-3 bg-gray-50 rounded-xl">
            <div className="pr-4">
              <p className="font-medium text-gray-900">No declaration on honour for a missing boarding pass</p>
              <p className="text-sm text-gray-500 mt-0.5">
                For National Agencies that require proof from the airline. A participant without a boarding pass must
                upload a written declaration from the airline that they took the flight, instead of signing a
                declaration on honour.
              </p>
            </div>
            <input
              type="checkbox"
              checked={project.requireAirlineDeclaration || false}
              onChange={(e) => updateProjectMutation.mutate({ requireAirlineDeclaration: e.target.checked })}
              disabled={updateProjectMutation.isPending}
              className="rounded border-gray-300 w-5 h-5 text-primary-600 focus:ring-primary-500"
            />
          </label>

          {aiOpen && (
            <div className="flex items-center justify-between p-3 bg-gray-50 rounded-xl">
              <div className="pr-4">
                <p className="font-medium text-gray-900">"Build your trips" email</p>
                <p className="text-sm text-gray-500 mt-0.5">
                  Sends every participant who hasn't submitted yet an email with their personal link to start the AI analysis.
                </p>
              </div>
              <Button
                variant="secondary"
                size="sm"
                loading={notifyEndedMutation.isPending}
                onClick={() => {
                  if (window.confirm('Send the "build your trips" email to all participants who haven\'t submitted yet?')) {
                    notifyEndedMutation.mutate();
                  }
                }}
              >
                <Send className="w-4 h-4 mr-1.5" />
                Send
              </Button>
            </div>
          )}

          <div className="p-3 bg-gray-50 rounded-xl">
            <div className="flex items-center justify-between">
              <div>
                <p className="font-medium text-gray-900">Car Travel Rate</p>
                <p className="text-sm text-gray-500 mt-0.5">
                  EUR per kilometer for car travel reimbursement
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  value={carRate}
                  onChange={(e) => setCarRate(e.target.value)}
                  onBlur={handleCarRateBlur}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleCarRateBlur();
                  }}
                  disabled={updateProjectMutation.isPending}
                  className="w-24 text-sm"
                />
                <span className="text-sm text-gray-500">EUR/km</span>
              </div>
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

// Common currencies for the "add currency" dropdown (covers Erasmus+ regions)
const OVERRIDE_CURRENCY_OPTIONS = [
  'PLN', 'CZK', 'HUF', 'RON', 'BGN', 'SEK', 'DKK', 'NOK', 'GBP', 'USD',
  'CHF', 'TRY', 'UAH', 'RSD', 'MKD', 'ALL', 'BAM', 'GEL', 'MDL', 'ISK',
];

interface OverrideRow {
  currencyCode: string;
  rate: string;          // user input (empty = no override, use mode-based rate)
  effectiveRate?: number; // current effective rate, shown as placeholder
}

function ExchangeRateSettingsCard({ project, projectId }: { project: any; projectId: string }) {
  const queryClient = useQueryClient();

  const [mode, setMode] = useState<ExchangeRateMode>(project.exchangeRateMode || 'PURCHASE_DATE');
  const [manualDate, setManualDate] = useState<string>(
    project.exchangeRateManualDate ? String(project.exchangeRateManualDate).slice(0, 10) : ''
  );
  const [rows, setRows] = useState<OverrideRow[]>([]);
  const [addCurrency, setAddCurrency] = useState('');
  const [lastResult, setLastResult] = useState<ProjectRecalcResult | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['org-project-currency-rates', projectId],
    queryFn: () => organisationApi.getProjectCurrencyRates(projectId),
  });

  // Build the editable override rows from detected currencies + saved overrides
  useEffect(() => {
    if (!data) return;
    setMode(data.exchangeRateMode);
    setManualDate(data.exchangeRateManualDate ? data.exchangeRateManualDate.slice(0, 10) : '');

    const overrideByCur = new Map(data.overrides.map((o) => [o.currencyCode, o.rate]));
    const seen = new Set<string>();
    const next: OverrideRow[] = [];
    for (const dc of data.detectedCurrencies) {
      seen.add(dc.currencyCode);
      next.push({
        currencyCode: dc.currencyCode,
        rate: overrideByCur.has(dc.currencyCode) ? String(overrideByCur.get(dc.currencyCode)) : '',
        effectiveRate: dc.effectiveRate,
      });
    }
    // Include overrides for currencies not (yet) present in any travel item
    for (const o of data.overrides) {
      if (!seen.has(o.currencyCode)) {
        next.push({ currencyCode: o.currencyCode, rate: String(o.rate) });
      }
    }
    setRows(next);
  }, [data]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      // Persist mode/date if it changed
      const modeChanged =
        mode !== (data?.exchangeRateMode || 'PURCHASE_DATE') ||
        (manualDate || null) !== (data?.exchangeRateManualDate ? data.exchangeRateManualDate.slice(0, 10) : null);
      let recalc: ProjectRecalcResult | undefined;
      if (modeChanged) {
        const resp = await organisationApi.updateProject(projectId, {
          exchangeRateMode: mode,
          exchangeRateManualDate: mode === 'MANUAL_DATE' ? (manualDate || null) : null,
        });
        recalc = resp.recalc;
      }
      // Persist per-currency overrides (rows with a valid positive number)
      const overrides = rows
        .map((r) => ({ currencyCode: r.currencyCode.toUpperCase(), rate: parseFloat(r.rate) }))
        .filter((o) => o.currencyCode && !isNaN(o.rate) && o.rate > 0);
      const resp2 = await organisationApi.updateProjectCurrencyRates(projectId, overrides);
      return resp2.recalc ?? recalc;
    },
    onSuccess: (recalc) => {
      setLastResult(recalc ?? null);
      toast.success('Exchange rates saved and amounts recalculated');
      queryClient.invalidateQueries({ queryKey: ['org-project-currency-rates', projectId] });
      queryClient.invalidateQueries({ queryKey: ['org-project', projectId] });
      queryClient.invalidateQueries({ queryKey: ['org-participants', projectId] });
    },
    onError: (err: Error) => {
      toast.error(err.message || 'Failed to save exchange rates');
    },
  });

  const handleSave = () => {
    if (mode === 'MANUAL_DATE' && !manualDate) {
      toast.error('Please choose the date to use for exchange rates');
      return;
    }
    if (!window.confirm('This updates converted EUR amounts for all participants except those already marked Paid. Continue?')) {
      return;
    }
    saveMutation.mutate();
  };

  const addRow = () => {
    if (!addCurrency) return;
    if (rows.some((r) => r.currencyCode === addCurrency)) {
      toast.error(`${addCurrency} is already in the list`);
      return;
    }
    setRows([...rows, { currencyCode: addCurrency, rate: '' }]);
    setAddCurrency('');
  };

  return (
    <Card className="lg:col-span-2">
      <CardHeader>
        <h3 className="font-semibold text-gray-900">Exchange Rate Settings</h3>
        <p className="text-sm text-gray-500 mt-1">
          Control how foreign-currency receipts are converted to EUR for this project.
        </p>
      </CardHeader>
      <CardContent>
        <div className="space-y-5">
          {/* Mode selector */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Conversion basis</label>
            <select
              value={mode}
              onChange={(e) => setMode(e.target.value as ExchangeRateMode)}
              className="w-full px-4 py-2.5 rounded-lg border border-gray-300 focus:ring-2 focus:ring-primary-500 focus:border-transparent"
            >
              <option value="PURCHASE_DATE">By purchase date (recommended)</option>
              <option value="PROJECT_END_DATE">By project end date (one rate per currency)</option>
              <option value="MANUAL_DATE">By a specific date (one rate per currency)</option>
            </select>
            {mode === 'MANUAL_DATE' && (
              <div className="mt-3">
                <label className="block text-sm font-medium text-gray-700 mb-1">Exchange rate date</label>
                <Input type="date" value={manualDate} onChange={(e) => setManualDate(e.target.value)} className="w-full sm:w-56" />
                <p className="text-xs text-gray-500 mt-1">
                  If this month's official rates aren't published yet, the latest available rate is used — re-save after the date to refresh.
                </p>
              </div>
            )}
          </div>

          {/* Per-currency overrides */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Manual rate overrides</label>
            <p className="text-xs text-gray-500 mb-3">
              Override the rate for specific currencies. Leave blank to use the conversion basis above. 1 unit of currency = X EUR.
            </p>
            {mode === 'PURCHASE_DATE' && (
              <div className="flex items-start gap-2 rounded-lg bg-blue-50 border border-blue-200 p-3 mb-3 text-xs text-blue-800">
                <Info className="w-4 h-4 mt-0.5 flex-shrink-0" />
                <span>
                  Each travel item is converted at the official rate for its own purchase date, so the rate differs
                  across items — there is no single rate per currency. Add an override below only if you want to lock a
                  specific rate for a currency (it then applies to all of that currency's items regardless of date).
                </span>
              </div>
            )}
            {isLoading ? (
              <p className="text-sm text-gray-400">Loading currencies…</p>
            ) : (
              <div className="space-y-2">
                {rows.length === 0 && (
                  <p className="text-sm text-gray-400">No currencies detected yet. Add one below to pre-set its rate.</p>
                )}
                {rows.map((row, idx) => (
                  <div key={row.currencyCode} className="flex items-center gap-3 p-2.5 bg-gray-50 rounded-xl">
                    <span className="font-mono font-semibold text-gray-800 w-14">{row.currencyCode}</span>
                    <div className="flex items-center gap-2 flex-1">
                      <span className="text-sm text-gray-500">1 {row.currencyCode} =</span>
                      <Input
                        type="number"
                        step="0.0001"
                        min="0"
                        value={row.rate}
                        placeholder={mode !== 'PURCHASE_DATE' && row.effectiveRate != null ? row.effectiveRate.toFixed(4) : 'rate'}
                        onChange={(e) => {
                          const next = [...rows];
                          next[idx] = { ...row, rate: e.target.value };
                          setRows(next);
                        }}
                        className="w-32 text-sm [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                      />
                      <span className="text-sm text-gray-500">EUR</span>
                      {row.rate === '' && (
                        mode === 'PURCHASE_DATE' ? (
                          <span className="text-xs text-gray-400 italic">(varies by purchase date)</span>
                        ) : row.effectiveRate != null ? (
                          <span className="text-xs text-gray-400">(currently {row.effectiveRate.toFixed(4)})</span>
                        ) : null
                      )}
                    </div>
                    <button
                      onClick={() => setRows(rows.filter((_, i) => i !== idx))}
                      className="p-1.5 text-gray-400 hover:text-red-500 transition-colors"
                      title="Remove override"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ))}

                {/* Add currency */}
                <div className="flex items-center gap-2 pt-1">
                  <select
                    value={addCurrency}
                    onChange={(e) => setAddCurrency(e.target.value)}
                    className="px-3 py-2 rounded-lg border border-gray-300 text-sm focus:ring-2 focus:ring-primary-500 focus:border-transparent"
                  >
                    <option value="">Add a currency…</option>
                    {OVERRIDE_CURRENCY_OPTIONS.filter((c) => !rows.some((r) => r.currencyCode === c)).map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                  <button
                    onClick={addRow}
                    disabled={!addCurrency}
                    className="inline-flex items-center gap-1 px-3 py-2 text-sm font-medium text-primary-600 hover:bg-primary-50 rounded-lg disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <Plus className="w-4 h-4" />
                    Add
                  </button>
                </div>
              </div>
            )}
          </div>

          {lastResult && (
            <div className="text-xs text-gray-500 bg-emerald-50 border border-emerald-200 rounded-lg p-3">
              Recalculated {lastResult.itemsUpdated} travel item(s) across {lastResult.participantsUpdated} participant(s).
              {lastResult.itemsSkippedPaid > 0 && ` ${lastResult.itemsSkippedPaid} item(s) on already-paid participants were left unchanged.`}
            </div>
          )}

          <div className="flex justify-end">
            <Button onClick={handleSave} loading={saveMutation.isPending}>
              <RefreshCw className="w-4 h-4 mr-2" />
              Save &amp; recalculate
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
