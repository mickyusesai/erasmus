import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useDropzone } from 'react-dropzone';
import toast from 'react-hot-toast';
import {
  Upload,
  FileText,
  CheckCircle,
  AlertCircle,
  ChevronRight,
  Trash2,
  ExternalLink,
  Plane,
  Train,
  Bus,
  Car,
  Ship,
  HelpCircle,
  Loader2,
  Plus,
  AlertTriangle,
  MapPin,
  Ticket,
  X,
  Share2,
  Info,
  FileCheck,
  Users,
  EyeOff,
  Eye,
  ArrowRight,
  Repeat,
  Lock,
  ChevronLeft,
} from 'lucide-react';
import { motion, AnimatePresence, useDragControls, type PanInfo } from 'framer-motion';
import { Card, CardContent, CardHeader } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Select } from '../../components/ui/Select';
import { Modal } from '../../components/ui/Modal';
import { MissingBoardingPassModal } from '../../components/participant/MissingBoardingPassModal';
import { SignaturePad } from '../../components/participant/SignaturePad';
import { ReceiptsCard } from '../../components/participant/ReceiptsCard';
import { isReceiptDocument } from '../../utils/documentKinds';
import { acceptWithIphonePhotos, dropzoneAcceptWithIphonePhotos, isIphonePhoto, toUploadableFile } from '../../utils/iphonePhotos';
import { rejectionMessage, uploadErrorMessage } from '../../utils/uploadErrors';
import { isFlightProof, flightHasProof } from '../../utils/flightProof';
import { computePayable } from '../../utils/reimbursementMath';
import { tripHasNoPrice } from '../../utils/tripPrice';
import { sameCountry, normalizeCountryName } from '../../utils/countryName';
import DisseminationPage from './DisseminationPage';
import {
  participantApi,
  ParticipantAuthResponse,
  TravelItem,
  TransportMode,
  DocumentType,
  Document,
  DeclarationOfTravel,
  ApiError,
} from '../../services/api';
import { clsx } from 'clsx';

/** Maximum uploads per participant (mirrors MAX_DOCUMENTS in the backend upload route) */
const MAX_DOCUMENTS = 25;

/** Documents that never become travel items (boarding passes, receipts for allowances, declarations) */
function isNonTripDocument(d: Document): boolean {
  return (
    d.documentType === 'FLIGHT_BOARDING_PASS' ||
    d.documentType === 'AIRLINE_DECLARATION' ||
    d.documentType === 'HOTEL_INVOICE' ||
    d.documentType === 'MEAL_RECEIPT' ||
    d.documentType === 'GREEN_TRAVEL_DECLARATION'
  );
}

// Helper function to format dates as DD-MM-YYYY (European format)
function formatDate(dateInput: string | Date): string {
  const date = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  const day = date.getDate().toString().padStart(2, '0');
  const month = (date.getMonth() + 1).toString().padStart(2, '0');
  const year = date.getFullYear();
  return `${day}-${month}-${year}`;
}

// Helper function to format currency with always 2 decimals
function formatCurrency(amount: number, currency: string = 'EUR'): string {
  return new Intl.NumberFormat('de-DE', {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

type Step = 1 | 2 | 3;

const transportIcons: Record<TransportMode, React.ElementType> = {
  PLANE: Plane,
  TRAIN: Train,
  BUS: Bus,
  CAR: Car,
  FERRY: Ship,
  OTHER: HelpCircle,
};

const transportOptions = [
  { value: 'PLANE', label: 'Plane' },
  { value: 'TRAIN', label: 'Train' },
  { value: 'BUS', label: 'Bus' },
  { value: 'CAR', label: 'Car' },
  { value: 'FERRY', label: 'Ferry' },
  { value: 'OTHER', label: 'Other' },
];

// Inspiring quotes from Erasmus of Rotterdam for the loading screen
const erasmusQuotes = [
  { quote: "The desire to write grows with writing.", author: "Erasmus of Rotterdam" },
  { quote: "In the land of the blind, the one-eyed man is king.", author: "Erasmus of Rotterdam" },
  { quote: "Give light, and the darkness will disappear of itself.", author: "Erasmus of Rotterdam" },
  { quote: "When I get a little money I buy books; and if any is left I buy food and clothes.", author: "Erasmus of Rotterdam" },
  { quote: "It is the chiefest point of happiness that a man is willing to be what he is.", author: "Erasmus of Rotterdam" },
  { quote: "The more ignorant, the more bold.", author: "Erasmus of Rotterdam" },
  { quote: "Prevention is better than cure.", author: "Erasmus of Rotterdam" },
  { quote: "Fortune favors the audacious.", author: "Erasmus of Rotterdam" },
  { quote: "A good portion of speaking will consist in knowing how to lie.", author: "Erasmus of Rotterdam" },
  { quote: "Man's mind is so formed that it is far more susceptible to falsehood than to truth.", author: "Erasmus of Rotterdam" },
  { quote: "By a Carpenter mankind was made, and only by that Carpenter can mankind be remade.", author: "Erasmus of Rotterdam" },
  { quote: "No one is injured save by himself.", author: "Erasmus of Rotterdam" },
  { quote: "Your library is your paradise.", author: "Erasmus of Rotterdam" },
  { quote: "Time takes away the grief of men.", author: "Erasmus of Rotterdam" },
  { quote: "Whether a party can have much success without a woman present I must ask others to decide.", author: "Erasmus of Rotterdam" },
];

// Loading screen component with travel animation, progress stages, and rotating Erasmus quotes
function ConsolidationLoading({ documentCount = 1 }: { documentCount?: number }) {
  const [quoteIndex, setQuoteIndex] = useState(0);
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    const quoteInterval = setInterval(() => {
      setQuoteIndex((prev) => (prev + 1) % erasmusQuotes.length);
    }, 4000);
    return () => clearInterval(quoteInterval);
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      setElapsed((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const currentQuote = erasmusQuotes[quoteIndex];

  // Estimate total time based on document count (~30s per doc, min 60s, max 300s)
  const estimatedSeconds = Math.max(60, Math.min(300, documentCount * 30));
  const estimatedMinutes = Math.ceil(estimatedSeconds / 60);
  const timeEstimate = estimatedMinutes <= 1
    ? 'about a minute'
    : `about ${estimatedMinutes} minutes`;

  // Progress stages scaled proportionally to estimated time
  const factor = estimatedSeconds / 120;
  const getProgressStage = () => {
    if (elapsed < 15 * factor) return { label: 'Analyzing your documents...', progress: 20 };
    if (elapsed < 40 * factor) return { label: 'Extracting travel details...', progress: 45 };
    if (elapsed < 70 * factor) return { label: 'Building your travel journey...', progress: 70 };
    return { label: 'Almost done, finalizing...', progress: 90 };
  };
  const stage = getProgressStage();

  return (
    <div className="fixed inset-0 bg-white/95 backdrop-blur-sm z-50 flex items-center justify-center">
      <style>{`
        @keyframes fly-plane {
          0% { left: -10%; }
          100% { left: 110%; }
        }
        .plane-animation {
          animation: fly-plane 6s linear infinite;
        }
        @keyframes dash-travel {
          to { stroke-dashoffset: -20; }
        }
        .dotted-path {
          stroke-dasharray: 8 6;
          animation: dash-travel 1.5s linear infinite;
        }
      `}</style>
      <div className="max-w-lg mx-auto text-center px-6">
        {/* Travel-themed animation: plane flying along dotted path */}
        <div className="relative w-full h-24 mb-6 overflow-hidden">
          <svg className="absolute inset-0 w-full h-full" viewBox="0 0 400 80" preserveAspectRatio="none">
            <path
              d="M 0 40 Q 100 10, 200 40 Q 300 70, 400 40"
              fill="none"
              stroke="#c7d2fe"
              strokeWidth="2"
              className="dotted-path"
            />
          </svg>
          <div className="plane-animation absolute top-1/2 -translate-y-1/2" style={{ position: 'absolute' }}>
            <Plane className="w-8 h-8 text-primary-600 -rotate-12" />
          </div>
        </div>

        {/* Progress stage label */}
        <h3 className="text-xl font-semibold text-gray-900 mb-2">
          {stage.label}
        </h3>

        {/* Progress bar */}
        <div className="w-64 h-2 bg-gray-200 rounded-full mx-auto mb-2">
          <div
            className="h-2 bg-primary-500 rounded-full transition-all duration-1000 ease-linear"
            style={{ width: `${stage.progress}%` }}
          />
        </div>
        <p className="text-sm text-gray-500 mb-6">
          This usually takes {timeEstimate}
        </p>

        {/* Erasmus quote (secondary) */}
        <div className="bg-gradient-to-br from-primary-50 to-blue-50 rounded-2xl p-5 border border-primary-100">
          <p className="text-base italic text-gray-700 mb-2">
            &ldquo;{currentQuote.quote}&rdquo;
          </p>
          <p className="text-xs text-primary-600 font-medium">
            &mdash; {currentQuote.author}
          </p>
        </div>

        {/* Progress hint */}
        <p className="text-xs text-gray-400 mt-6">
          Please don&apos;t close this page while we process your documents
        </p>
      </div>
    </div>
  );
}

// Supported currencies from InforEuro
const currencyOptions = [
  { value: 'EUR', label: 'EUR - Euro' },
  { value: 'PLN', label: 'PLN - Polish Zloty' },
  { value: 'CZK', label: 'CZK - Czech Koruna' },
  { value: 'HUF', label: 'HUF - Hungarian Forint' },
  { value: 'RON', label: 'RON - Romanian Leu' },
  { value: 'BGN', label: 'BGN - Bulgarian Lev' },
  { value: 'SEK', label: 'SEK - Swedish Krona' },
  { value: 'DKK', label: 'DKK - Danish Krone' },
  { value: 'NOK', label: 'NOK - Norwegian Krone' },
  { value: 'GBP', label: 'GBP - British Pound' },
  { value: 'USD', label: 'USD - US Dollar' },
  { value: 'CHF', label: 'CHF - Swiss Franc' },
  { value: 'TRY', label: 'TRY - Turkish Lira' },
  { value: 'UAH', label: 'UAH - Ukrainian Hryvnia' },
  { value: 'RSD', label: 'RSD - Serbian Dinar' },
  { value: 'MKD', label: 'MKD - Macedonian Denar' },
  { value: 'ALL', label: 'ALL - Albanian Lek' },
  { value: 'BAM', label: 'BAM - Bosnian Mark' },
  { value: 'GEL', label: 'GEL - Georgian Lari' },
  { value: 'MDL', label: 'MDL - Moldovan Leu' },
  { value: 'ISK', label: 'ISK - Icelandic Krona' },
];

// Subtle icon colors (without background circles)
const transportIconColors: Record<TransportMode, string> = {
  PLANE: 'text-blue-600',
  TRAIN: 'text-emerald-600',
  BUS: 'text-amber-600',
  CAR: 'text-purple-600',
  FERRY: 'text-cyan-600',
  OTHER: 'text-gray-500',
};

// Background colors for the container (subtle)
const transportBgColors: Record<TransportMode, string> = {
  PLANE: 'bg-blue-50 border-blue-200',
  TRAIN: 'bg-emerald-50 border-emerald-200',
  BUS: 'bg-amber-50 border-amber-200',
  CAR: 'bg-purple-50 border-purple-200',
  FERRY: 'bg-cyan-50 border-cyan-200',
  OTHER: 'bg-gray-50 border-gray-200',
};

type ActiveTab = 'reimbursement' | 'dissemination';

export default function ReimbursementPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const token = searchParams.get('token');
  const [currentStep, setCurrentStep] = useState<Step>(1);
  // Set when Step 3's "Fix" jump sends the user back to a specific trip in Step 2
  const [focusItemId, setFocusItemId] = useState<string | null>(null);
  const [hasSetInitialStep, setHasSetInitialStep] = useState(false);
  const [activeTab, setActiveTab] = useState<ActiveTab>('reimbursement');
  const [aiConsolidationWarnings, setAiConsolidationWarnings] = useState<string[]>([]);

  useEffect(() => {
    if (!token) {
      navigate('/invalid-link');
    }
  }, [token, navigate]);

  const { data, isLoading, error } = useQuery({
    queryKey: ['participant-auth'],
    queryFn: () => participantApi.authenticate(token!),
    enabled: !!token,
    retry: (failureCount, err) => {
      // Retry up to 3 times on transient server errors (5xx), never on 4xx (invalid token)
      if (err instanceof ApiError && err.status >= 400 && err.status < 500) return false;
      return failureCount < 3;
    },
    retryDelay: (attemptIndex) => Math.min(1000 * Math.pow(2, attemptIndex), 10000),
  });

  // Set initial step based on whether travel items already exist
  // If they have items, land on Step 2 (Check Data), otherwise Step 1 (Upload)
  useEffect(() => {
    if (data && !hasSetInitialStep && data.participant.status === 'DRAFT') {
      const shouldStartOnStep2 = data.travelItems.length > 0;
      if (shouldStartOnStep2) {
        setCurrentStep(2);
      }
      setHasSetInitialStep(true);
    }
  }, [data, hasSetInitialStep]);

  if (!token) return null;

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center">
          <Loader2 className="w-12 h-12 text-primary-500 animate-spin mx-auto" />
          <p className="text-gray-500 mt-4">Loading your reimbursement page...</p>
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <Card className="max-w-md w-full">
          <CardContent className="text-center py-8">
            <AlertCircle className="w-16 h-16 text-red-400 mx-auto mb-4" />
            <h1 className="text-xl font-bold text-gray-900 mb-2">Invalid Link</h1>
            <p className="text-gray-500">
              This magic link is invalid or has expired. Please contact the project organizers for a new link.
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  const isComplete = data.participant.status !== 'DRAFT';
  const disseminationEnabled = data.project.disseminationEnabled;
  // AI analysis ("Build my trips") is locked until the project ends, unless the
  // organisation opened it early. Participants upload before/during the project.
  const aiUnlocked =
    !!data.project.aiAnalysisUnlocked || new Date() >= new Date(data.project.endDate);

  return (
    <div className="min-h-screen pb-12">
      {/* Header — compact mockup style: title, name chip, step pill, slim progress */}
      <div className="max-w-4xl mx-auto px-4 pt-5">
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-2xl font-bold text-gray-900">Reimbursement</h1>
          {!isComplete && activeTab === 'reimbursement' && (
            <span className="px-3 py-1 rounded-full bg-primary-100 text-primary-700 text-sm font-semibold whitespace-nowrap">
              Step {currentStep} of 3
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 mt-1.5">
          <span className="w-6 h-6 rounded-full bg-gradient-to-br from-primary-600 to-fuchsia-500 text-white text-[10px] font-bold flex items-center justify-center flex-shrink-0">
            {(data.participant.firstName?.[0] || '') + (data.participant.lastName?.[0] || '')}
          </span>
          <span className="text-sm text-gray-500 font-medium truncate">
            {data.participant.firstName} {data.participant.lastName}
          </span>
        </div>

        {/* Tabs (when dissemination is enabled) */}
        {disseminationEnabled && (
          <div className="mt-4 flex gap-2">
            <button
              onClick={() => setActiveTab('reimbursement')}
              className={clsx(
                'px-4 py-2 rounded-full text-sm font-medium transition-all',
                activeTab === 'reimbursement'
                  ? 'bg-primary-600 text-white'
                  : 'bg-white text-gray-600 border border-gray-200 hover:bg-gray-50'
              )}
            >
              <Ticket className="w-4 h-4 inline-block mr-2" />
              Reimbursement
            </button>
            <button
              onClick={() => setActiveTab('dissemination')}
              className={clsx(
                'px-4 py-2 rounded-full text-sm font-medium transition-all flex items-center gap-2',
                activeTab === 'dissemination'
                  ? 'bg-primary-600 text-white'
                  : 'bg-white text-gray-600 border border-gray-200 hover:bg-gray-50'
              )}
            >
              <Share2 className="w-4 h-4" />
              Dissemination
              {data.disseminationStatus && (
                <span
                  className={clsx(
                    'w-2 h-2 rounded-full',
                    data.disseminationStatus.hasDisseminationActivity &&
                      data.disseminationStatus.hasSocialMediaPost
                      ? 'bg-green-400'
                      : 'bg-amber-400'
                  )}
                />
              )}
            </button>
          </div>
        )}

        {/* Progress Steps (only for reimbursement tab) */}
        {!isComplete && activeTab === 'reimbursement' && (
          <div className="mt-4">
            <ProgressSteps currentStep={currentStep} />
          </div>
        )}
      </div>

      {/* Content */}
      <div className="max-w-4xl mx-auto px-4 mt-4">
        {/* The practice project: an organiser is trying this page with a made-up participant */}
        {data.practice && (
          <div className="mb-4 flex items-start gap-2 px-4 py-3 rounded-xl bg-primary-50 border border-primary-100 text-sm text-primary-900" data-practice-banner>
            <Info className="w-4 h-4 text-primary-600 flex-shrink-0 mt-0.5" />
            <p>
              <span className="font-medium">Practice project.</span>{' '}
              {data.practice.playedByOrganiser
? `This is what your participants see. You are ${data.participant.firstName}, a made-up participant: nothing here is real and no email is sent. Go through the three steps and hand in; then you go back to your own side.`
                : `This is the page ${data.participant.firstName} would see. ${data.participant.firstName} is made up: nothing here is real and no email is sent.`}
              {' '}
              <a href={`/org/projects/${data.project.id}`} className="underline font-medium whitespace-nowrap">
                Back to the practice project
              </a>
            </p>
          </div>
        )}

        {/* Reopen banner - shown when organisation reopened the reimbursement */}
        {data.participant.reopenMessage && data.participant.status === 'DRAFT' && (
          <div className="mb-4 mt-2 bg-amber-50 border border-amber-300 rounded-xl p-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-amber-800">Your reimbursement was reopened</p>
                <p className="text-amber-700 text-sm mt-1">The organisation has asked you to make changes:</p>
                <div className="mt-2 bg-white border border-amber-200 rounded-lg px-3 py-2 text-sm text-gray-700 whitespace-pre-wrap">
                  {data.participant.reopenMessage}
                </div>
                <p className="text-amber-600 text-xs mt-2">Please make the requested changes and submit again.</p>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'dissemination' ? (
          <Card className="mt-6">
            <CardContent className="p-6">
              <DisseminationPage
                token={token}
                participantCountry={data.participant.country}
              />
            </CardContent>
          </Card>
        ) : isComplete ? (
          <CompletedView data={data} token={token} />
        ) : (
          <>
            {currentStep === 1 && (
              <Step1Upload
                data={data}
                token={token}
                aiUnlocked={aiUnlocked}
                onNext={async () => {
                  if (data.participant.noReimbursement) {
                    // Skip steps 2 & 3 — mark complete directly
                    try {
                      const result = await participantApi.markComplete(token);
                      if ('success' in result && result.success) {
                        queryClient.invalidateQueries({ queryKey: ['participant-auth'] });
                        toast.success('Submitted successfully!');
                      }
                    } catch {
                      toast.error('Failed to submit');
                    }
                  } else {
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                    setCurrentStep(2);
                  }
                }}
                onAiWarnings={setAiConsolidationWarnings}
              />
            )}
            {currentStep === 2 && (
              <Step2CheckData
                data={data}
                token={token}
                onBack={() => { window.scrollTo({ top: 0, behavior: 'smooth' }); setCurrentStep(1); }}
                onNext={() => { window.scrollTo({ top: 0, behavior: 'smooth' }); setCurrentStep(3); }}
                aiWarnings={aiConsolidationWarnings}
                focusItemId={focusItemId}
                onFocusHandled={() => setFocusItemId(null)}
              />
            )}
            {currentStep === 3 && (
              <Step3Confirm
                data={data}
                token={token}
                onBack={() => { window.scrollTo({ top: 0, behavior: 'smooth' }); setCurrentStep(2); }}
                onFixItem={(travelItemId) => {
                  setFocusItemId(travelItemId);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                  setCurrentStep(2);
                }}
              />
            )}
          </>
        )}

        {/* GDPR Notice - always visible at bottom */}
        <p className="mt-8 mb-4 text-xs text-gray-400 text-center">
          Your data is handled according to GDPR regulations. Only the project team will have access to your information. Data will be stored for reimbursement and auditing purposes and will be removed after a reasonable period.
        </p>
      </div>
    </div>
  );
}

function ProgressSteps({ currentStep }: { currentStep: Step }) {
  return (
    <div className="flex items-center gap-1.5">
      {[1, 2, 3].map((num) => (
        <div
          key={num}
          className={clsx(
            'h-1.5 flex-1 rounded-full transition-all duration-300',
            currentStep >= num ? 'bg-gradient-to-r from-primary-600 to-fuchsia-500' : 'bg-gray-200'
          )}
        />
      ))}
    </div>
  );
}

// Horizontal swipe carousel for reviewing travel items one at a time.
// Drag is only started when the pointer doesn't land on an interactive control,
// so the inline edit fields inside each card keep working normally.
function TravelSwipeCarousel({
  slides,
  apiRef,
  tripCount,
}: {
  slides: { key: string; node: React.ReactNode }[];
  apiRef?: React.MutableRefObject<{ goTo: (i: number) => void } | null>;
  /** Number of leading slides that are trips; any extra slides (e.g. the cost summary) get a different label */
  tripCount?: number;
}) {
  const [index, setIndex] = useState(0);
  const controls = useDragControls();
  const count = slides.length;
  const clamped = Math.min(index, Math.max(0, count - 1));

  useEffect(() => {
    if (index > count - 1) setIndex(Math.max(0, count - 1));
  }, [count, index]);

  // Expose an imperative jump so the parent can navigate (e.g. to the first
  // unconfirmed trip when "Confirm all" is tapped).
  useEffect(() => {
    if (apiRef) apiRef.current = { goTo: (i: number) => setIndex(Math.max(0, Math.min(count - 1, i))) };
    return () => {
      if (apiRef) apiRef.current = null;
    };
  }, [apiRef, count]);

  if (count === 0) return null;

  const go = (delta: number) => setIndex((i) => Math.max(0, Math.min(count - 1, i + delta)));

  const startDrag = (e: React.PointerEvent) => {
    const el = e.target as HTMLElement;
    if (el.closest('input,select,textarea,button,a,label,[role="button"],[contenteditable="true"]')) return;
    controls.start(e);
  };

  const handleDragEnd = (_e: unknown, info: PanInfo) => {
    if (info.offset.x < -70 && clamped < count - 1) go(1);
    else if (info.offset.x > 70 && clamped > 0) go(-1);
  };

  return (
    <div>
      {/* Carousel header: position + arrows */}
      <div className="flex items-center justify-between mb-3">
        <span className="text-sm font-medium text-gray-500">
          {tripCount != null && clamped >= tripCount
            ? 'Cost summary'
            : `Trip ${clamped + 1} / ${tripCount ?? count}`}
          {count > 1 ? ' · swipe →' : ''}
        </span>
        {count > 1 && (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => go(-1)}
              disabled={clamped === 0}
              className="w-9 h-9 rounded-full border border-gray-200 flex items-center justify-center text-gray-500 disabled:opacity-40 hover:bg-gray-50 transition-colors"
              aria-label="Previous trip"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => go(1)}
              disabled={clamped === count - 1}
              className="w-9 h-9 rounded-full border border-gray-200 flex items-center justify-center text-gray-500 disabled:opacity-40 hover:bg-gray-50 transition-colors"
              aria-label="Next trip"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      <div className="relative overflow-hidden touch-pan-y">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={slides[clamped].key}
            drag={count > 1 ? 'x' : false}
            dragListener={false}
            dragControls={controls}
            dragConstraints={{ left: 0, right: 0 }}
            dragElastic={0.2}
            onDragEnd={handleDragEnd}
            onPointerDown={count > 1 ? startDrag : undefined}
            initial={{ opacity: 0, x: 30 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -30 }}
            transition={{ duration: 0.18 }}
          >
            {slides[clamped].node}
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Dots */}
      {count > 1 && (
        <div className="flex justify-center flex-wrap gap-1.5 mt-4">
          {slides.map((s, i) => (
            <button
              key={s.key}
              type="button"
              onClick={() => setIndex(i)}
              aria-label={`Go to trip ${i + 1}`}
              className={clsx(
                'h-1.5 rounded-full transition-all',
                i === clamped ? 'w-6 bg-primary-600' : 'w-1.5 bg-gray-300 hover:bg-gray-400'
              )}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function CompletedView({ data, token }: { data: ParticipantAuthResponse; token: string }) {
  return (
    <>
    {data.greenTravel && (
      <div className="mt-6">
        <ReceiptsCard data={data} token={token} compact />
      </div>
    )}
    <Card className="mt-6">
      <CardContent className="py-12 text-center">
        <div className="w-20 h-20 rounded-full bg-emerald-100 flex items-center justify-center mx-auto mb-6">
          <CheckCircle className="w-10 h-10 text-emerald-600" />
        </div>
        <h2 className="text-2xl font-bold text-gray-900 mb-2">
          Your reimbursement file is complete!
        </h2>
        <p className="text-gray-500 max-w-md mx-auto">
          Thank you for submitting your travel documents. The project team will review your submission and process your reimbursement.
        </p>

        <div className="mt-8 p-6 bg-gray-50 rounded-2xl max-w-sm mx-auto">
          <p className="text-sm text-gray-500 mb-1">Amount to reimburse</p>
          <p className="text-3xl font-bold text-gray-900">
            {new Intl.NumberFormat('de-DE', {
              style: 'currency',
              currency: 'EUR',
            }).format(data.reimbursementSummary?.amountToReimburse || 0)}
          </p>
          <p className="text-xs text-gray-400 mt-2">
            Status: {data.participant.status.replace('_', ' ')}
          </p>
        </div>

        {/* The practice project: the organiser played this participant; the rest happens on their side */}
        {data.practice?.playedByOrganiser && (
          <div className="mt-8 p-5 rounded-2xl bg-primary-50 border border-primary-100 max-w-md mx-auto text-left" data-practice-done>
            <p className="font-semibold text-primary-900">That is all a participant does</p>
            <p className="text-sm text-primary-900/80 mt-1">
              Now look at it from your side: {data.participant.firstName}'s reimbursement is waiting in your practice project, with the AI check
              next to it.
            </p>
            <a
              href={`/org/projects/${data.project.id}`}
              className="mt-3 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-soft text-white text-sm font-medium hover:opacity-90 transition-opacity"
            >
              Back to the practice project
            </a>
          </div>
        )}
      </CardContent>
    </Card>
    </>
  );
}

function Step1Upload({
  data,
  token,
  aiUnlocked,
  onNext,
  onAiWarnings,
}: {
  data: ParticipantAuthResponse;
  token: string;
  aiUnlocked: boolean;
  onNext: () => void;
  onAiWarnings: (warnings: string[]) => void;
}) {
  const queryClient = useQueryClient();
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState({ current: 0, total: 0, filename: '' });
  const [consolidating, setConsolidating] = useState(false);
  const [showConfirmModal, setShowConfirmModal] = useState(false);

  // Practice project: the organiser plays this participant and gets tickets to upload
  const sampleTicketsMutation = useMutation({
    mutationFn: () => participantApi.addSampleTickets(token),
    onSuccess: async (result) => {
      await queryClient.refetchQueries({ queryKey: ['participant-auth'] });
      if (result.added > 0) toast.success(`${result.added} sample tickets added, and read already`);
      // The sample tickets come with their trips: straight on to checking them
      onNext();
    },
    onError: (err) => toast.error(err instanceof Error && err.message ? err.message : 'Could not add the sample tickets'),
  });

  const uploadMutation = useMutation({
    mutationFn: (file: File) => participantApi.uploadDocument(token, file),
    onSuccess: async () => {
      // Use refetchQueries to immediately show the uploaded file
      // (invalidateQueries only marks stale, doesn't wait for refetch)
      await queryClient.refetchQueries({ queryKey: ['participant-auth'] });
    },
    onError: (err) => {
      toast.error(uploadErrorMessage(err, 'Failed to upload document'), { duration: 8000 });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (docId: string) => participantApi.deleteDocument(token, docId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['participant-auth'] });
      toast.success('Document deleted');
    },
  });

  // Consolidation: AI analyzes all documents together to build the journey
  const consolidatingRef = useRef(false);
  const handleContinue = async () => {
    // Guard against double-clicks / race conditions
    if (consolidatingRef.current || consolidating) {
      console.log('[UI] Consolidation already in progress, ignoring');
      return;
    }
    consolidatingRef.current = true;
    setConsolidating(true);
    try {
      // Rebuilding after trips already exist must start from scratch, otherwise the
      // old trips (and their missing prices) are preserved and nothing changes.
      const result = await participantApi.consolidateJourney(token, { fresh: data.travelItems.length > 0 });
      setAnalysisFailure(null);

      // Store AI warnings to display on the next step as persistent banners
      const warnings = [...(result.warnings || [])];
      if (result.unreadableDocuments && result.unreadableDocuments.length > 0) {
        warnings.push(
          `We could not read ${result.unreadableDocuments.map((d) => `"${d.filename}"`).join(', ')} — please upload ${result.unreadableDocuments.length === 1 ? 'it' : 'them'} again as a photo or screenshot.`
        );
        toast(`${result.unreadableDocuments.length} file(s) could not be read — see the note on the next step`, { icon: '⚠️' });
      }
      onAiWarnings(warnings);

      // Refresh data and move to next step
      // Use refetchQueries instead of invalidateQueries to ensure fresh data is loaded
      // before advancing to step 2 (invalidateQueries only marks as stale, doesn't wait for refetch)
      await queryClient.refetchQueries({ queryKey: ['participant-auth'] });
      onNext();
    } catch (error) {
      console.error('Consolidation error:', error);
      const message =
        error instanceof ApiError && error.message && error.message !== 'An error occurred'
          ? error.message
          : 'The analysis could not be completed. Please try again.';
      const unreadable =
        error instanceof ApiError && Array.isArray(error.payload?.unreadableDocuments)
          ? (error.payload!.unreadableDocuments as { docId: string; filename: string }[])
          : [];
      setAnalysisFailure({ message, unreadable });
      toast.error(message);
    } finally {
      setConsolidating(false);
      consolidatingRef.current = false;
    }
  };

  const onDrop = useCallback(async (acceptedFiles: File[]) => {
    if (acceptedFiles.length === 0) return;

    setUploading(true);
    setUploadProgress({ current: 0, total: acceptedFiles.length, filename: '' });

    let uploaded = 0;
    const alreadyThere: string[] = [];
    for (let i = 0; i < acceptedFiles.length; i++) {
      const file = acceptedFiles[i];
      setUploadProgress({ current: i + 1, total: acceptedFiles.length, filename: file.name });
      try {
        const result = await uploadMutation.mutateAsync(file);
        if (result.duplicate) alreadyThere.push(file.name);
        else uploaded++;
      } catch {
        // Error already handled by mutation
      }
    }

    setUploading(false);
    setUploadProgress({ current: 0, total: 0, filename: '' });
    if (uploaded > 1) {
      toast.success(`${uploaded} documents uploaded`);
    } else if (uploaded === 1) {
      toast.success('Document uploaded');
    }
    // The same file twice is kept once (no duplicate for the trip builder or the organisation)
    if (alreadyThere.length > 0) {
      toast(
        alreadyThere.length === 1
          ? `You already uploaded "${alreadyThere[0]}", so it was not added twice`
          : `${alreadyThere.length} files were already uploaded, so they were not added twice`,
        { icon: 'ℹ️', duration: 6000 }
      );
    }
  }, [uploadMutation]);

  // Hotel/meal receipts are kept apart: not counted and not sent to the trip builder
  const travelDocs = data.documents.filter((d) => !isReceiptDocument(d));
  const receiptDocs = data.documents.filter(isReceiptDocument);
  const atDocumentLimit = travelDocs.length >= MAX_DOCUMENTS;
  // Result of the last failed analysis (shown inline so the participant knows what to fix)
  const [analysisFailure, setAnalysisFailure] = useState<{ message: string; unreadable: { docId: string; filename: string }[] } | null>(null);
  const { getRootProps, getInputProps, open } = useDropzone({
    onDrop,
    // A refused file used to be ignored without a word
    onDropRejected: (rejections) => toast.error(rejectionMessage(rejections), { duration: 8000 }),
    disabled: atDocumentLimit || uploading,
    noClick: true,
    accept: dropzoneAcceptWithIphonePhotos({
      'application/pdf': ['.pdf'],
      'image/jpeg': ['.jpg', '.jpeg'],
      'image/png': ['.png'],
      'image/webp': ['.webp'],
    }),
    maxSize: 10 * 1024 * 1024,
  });

  const docTypeLabels: Record<string, string> = {
    FLIGHT_INVOICE: 'Flight Invoice',
    FLIGHT_BOARDING_PASS: 'Boarding Pass',
    AIRLINE_DECLARATION: 'Airline Declaration',
    TRAIN_TICKET: 'Train Ticket',
    BUS_TICKET: 'Bus Ticket',
    FUEL_RECEIPT: 'Fuel Receipt',
    GREEN_TRAVEL_DECLARATION: 'Green Travel',
    HOTEL_INVOICE: 'Hotel Invoice',
    MEAL_RECEIPT: 'Meal Receipt',
    BANK_TRANSACTION: 'Bank Transaction',
    LUGGAGE_INVOICE: 'Luggage Invoice',
    INTERRAIL_PASS: 'Interrail Pass',
    OTHER: 'Other',
  };

  const isGreenTravel = data.greenTravel || false;

  // Handler to view document using signed URL
  const handleViewDocument = async (docId: string) => {
    try {
      const result = await participantApi.getDocumentUrl(token, docId);
      window.open(result.url, '_blank', 'noopener,noreferrer');
    } catch (error) {
      console.error('Failed to get document URL:', error);
      toast.error('Failed to open document');
    }
  };

  // Toggle the "no reimbursement" opt-out with an optimistic update
  const setNoReimbursementValue = async (newValue: boolean) => {
    queryClient.setQueryData(['participant-auth'], (old: typeof data | undefined) => {
      if (!old) return old;
      return { ...old, participant: { ...old.participant, noReimbursement: newValue } };
    });
    try {
      await participantApi.setNoReimbursement(token, newValue);
    } catch {
      queryClient.setQueryData(['participant-auth'], (old: typeof data | undefined) => {
        if (!old) return old;
        return { ...old, participant: { ...old.participant, noReimbursement: !newValue } };
      });
      toast.error('Failed to update preference');
    }
  };

  return (
    <>
      {/* Show loading screen with Erasmus quotes during consolidation */}
      {consolidating && <ConsolidationLoading documentCount={data.documents.length} />}

      {data.participant.noReimbursement ? (
        <Card>
          <CardContent className="py-12 text-center">
            <div className="w-16 h-16 rounded-full bg-blue-100 flex items-center justify-center mx-auto mb-4">
              <Info className="w-8 h-8 text-blue-600" />
            </div>
            <h3 className="text-lg font-semibold text-gray-900 mb-2">No reimbursement needed</h3>
            <p className="text-gray-500 max-w-md mx-auto mb-6">
              You've indicated that you don't need travel reimbursement. Click Continue to complete your submission.
            </p>
            <button
              onClick={onNext}
              className="px-6 py-3 bg-primary-600 text-white rounded-xl font-medium hover:bg-primary-700 transition-colors"
            >
              Continue
            </button>
            <div className="mt-4">
              <button
                onClick={() => setNoReimbursementValue(false)}
                className="text-sm text-gray-400 hover:text-gray-600"
              >
                Actually, I do need reimbursement
              </button>
            </div>
          </CardContent>
        </Card>
      ) : (
      <div className="space-y-4" {...getRootProps()}>
        <input {...getInputProps()} />

        {/* Status pill */}
        <div className="flex items-center gap-2 bg-white rounded-2xl border border-gray-200 px-4 py-3 shadow-sm">
          <span className={clsx('w-2.5 h-2.5 rounded-full', aiUnlocked ? 'bg-emerald-500' : 'bg-amber-500')} />
          <span className="text-sm font-medium text-gray-700">
            {aiUnlocked ? 'Project ended · ready to claim' : 'Project ongoing · keep uploading'}
          </span>
        </div>

        {/* Notes from the organisation (instructions, deadline, contact) */}
        {(data.project.participantInstructions || data.project.documentDeadline || data.project.contactEmail || data.project.contactPhone) && (
          <div className="bg-primary-50 border border-primary-100 rounded-2xl px-4 py-3">
            <div className="flex items-center gap-2 mb-1.5">
              <Info className="w-4 h-4 text-primary-600 flex-shrink-0" />
              <p className="text-sm font-semibold text-primary-800">
                Notes from {data.project.organisation?.name || 'the organisation'}
              </p>
            </div>
            {data.project.documentDeadline && (
              <p className="text-sm text-primary-900 font-medium">
                Please upload your documents by {formatDate(data.project.documentDeadline)}.
              </p>
            )}
            {data.project.participantInstructions && (
              <p className="text-sm text-primary-900/80 whitespace-pre-wrap mt-1">{data.project.participantInstructions}</p>
            )}
            {(data.project.contactEmail || data.project.contactPhone) && (
              <p className="text-xs text-primary-700 mt-2">
                Questions?{' '}
                {data.project.contactEmail && (
                  <a href={`mailto:${data.project.contactEmail}`} className="underline">{data.project.contactEmail}</a>
                )}
                {data.project.contactEmail && data.project.contactPhone && ' · '}
                {data.project.contactPhone && (
                  <a href={`tel:${data.project.contactPhone}`} className="underline">{data.project.contactPhone}</a>
                )}
              </p>
            )}
          </div>
        )}

        {/* Practice project: no tickets at hand, so here are some */}
        {data.practice?.playedByOrganiser && data.documents.length === 0 && (
          <div className="rounded-2xl p-[2px] bg-gradient-soft" data-practice-samples>
            <div className="bg-white rounded-[14px] p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div>
                <p className="font-semibold text-gray-900">No tickets at hand? Use the sample tickets</p>
                <p className="text-sm text-gray-600 mt-1">
                  Four files, as a participant would upload them: the tickets and boarding passes of {data.participant.firstName}'s flights to{' '}
                  {data.project.country} and back. They are read already, so you go straight on to checking the trips. (With real tickets the AI
                  takes a minute or two here.)
                </p>
              </div>
              <button
                type="button"
                onClick={() => sampleTicketsMutation.mutate()}
                disabled={sampleTicketsMutation.isPending}
                className="flex-shrink-0 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-gradient-soft text-white font-medium hover:opacity-90 transition-opacity disabled:opacity-70"
              >
                {sampleTicketsMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                {sampleTicketsMutation.isPending ? 'Adding…' : 'Use the sample tickets'}
              </button>
            </div>
          </div>
        )}

        {/* Gradient hero */}
        <div className="rounded-3xl p-6 sm:p-7 text-white bg-gradient-to-br from-primary-600 via-primary-600 to-fuchsia-500 shadow-lg">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/15 text-sm font-medium backdrop-blur">
            {aiUnlocked ? '✅ Project ended' : '⏳ Project in progress'}
          </span>
          <h2 className="text-2xl sm:text-3xl font-bold mt-4 leading-tight">
            {aiUnlocked ? 'Last check before we build your trips' : 'Collect now, claim later'}
          </h2>
          <p className="text-white/85 mt-3 leading-relaxed">
            {aiUnlocked ? (
              <><strong>{data.project.name}</strong> has ended. Make sure every document is here — when you continue, our AI reads them and creates your travel items.</>
            ) : (
              <><strong>{data.project.name}</strong> runs until <strong>{formatDate(data.project.endDate)}</strong>. Add every ticket, receipt &amp; boarding pass as you get them — we keep them safe so nothing is lost.</>
            )}
          </p>
          {isGreenTravel && (
            <p className="text-white/85 text-sm mt-3 bg-white/10 rounded-xl px-3 py-2">
              <strong>Green travel:</strong> your hotel and meal receipts can go in here too, or later in the
              “Food &amp; accommodation” section on the next step. They don't count towards the file limit. Your organisation
              decides the extra green-travel budget and you'll get an email once it's added.
            </p>
          )}
          <button
            type="button"
            onClick={open}
            disabled={atDocumentLimit || uploading}
            className="mt-5 w-full bg-white text-primary-700 rounded-2xl py-4 font-semibold text-lg hover:bg-white/90 transition-colors disabled:opacity-60 flex items-center justify-center gap-2"
          >
            {uploading ? (
              <><Loader2 className="w-5 h-5 animate-spin" /> Uploading{uploadProgress.total > 1 ? ` ${uploadProgress.current}/${uploadProgress.total}` : '…'}</>
            ) : (
              <><Plus className="w-5 h-5" /> Add files</>
            )}
          </button>
          {atDocumentLimit && (
            <p className="text-white/80 text-xs mt-2 text-center">
              Document limit reached ({MAX_DOCUMENTS}/{MAX_DOCUMENTS}). Combine pages into one PDF, or add items manually after building your trips.
            </p>
          )}
          {!atDocumentLimit && (
            <p className="text-white/70 text-xs mt-2 text-center">PDF, JPG, PNG or iPhone photo, up to 10MB · or drag &amp; drop here</p>
          )}
        </div>

        {/* Uploaded list */}
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100">
            <h3 className="font-semibold text-gray-900">Uploaded</h3>
            <span className={clsx('text-sm', travelDocs.length >= MAX_DOCUMENTS - 3 ? 'text-amber-600 font-medium' : 'text-gray-500')}>
              {travelDocs.length} of {MAX_DOCUMENTS} files
            </span>
          </div>
          {data.documents.length === 0 ? (
            <div className="px-4 py-8 text-center text-sm text-gray-400">
              No documents yet. Tap “Add files” to upload your tickets and receipts.
            </div>
          ) : (
            <ul className="divide-y divide-gray-100">
              {(isGreenTravel && receiptDocs.length > 0
                ? [
                    { key: 'travel', label: 'Tickets, boarding passes & invoices', docs: travelDocs },
                    { key: 'receipts', label: 'Food & accommodation receipts (not counted)', docs: receiptDocs },
                  ]
                : [{ key: 'all', label: null, docs: data.documents }]
              ).flatMap((group) => [
                group.label ? (
                  <li key={`h-${group.key}`} className="px-4 py-1.5 bg-gray-50 text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                    {group.label} · {group.docs.length}
                  </li>
                ) : null,
                ...group.docs.map((doc) => (
                <li key={doc.id} className="flex items-center gap-3 px-4 py-3">
                  <div className={clsx('w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0', isReceiptDocument(doc) ? 'bg-emerald-50' : 'bg-primary-50')}>
                    <FileText className={clsx('w-5 h-5', isReceiptDocument(doc) ? 'text-emerald-500' : 'text-primary-500')} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-medium text-gray-900 truncate text-sm">{doc.renamedFilename}</p>
                    <p className="text-xs mt-0.5">
                      {isGreenTravel ? (
                        <select
                          value={doc.documentType}
                          onChange={async (e) => {
                            try {
                              await participantApi.updateDocumentType(token, doc.id, e.target.value as DocumentType);
                              queryClient.invalidateQueries({ queryKey: ['participant-auth'] });
                            } catch {
                              toast.error('Could not change the document type');
                            }
                          }}
                          className="inline-block px-1.5 py-0.5 rounded bg-primary-50 text-primary-600 font-medium mr-1 border-0 text-xs"
                          title="Correct the detected type"
                        >
                          {Object.entries(docTypeLabels).map(([value, label]) => (
                            <option key={value} value={value}>{label}</option>
                          ))}
                        </select>
                      ) : (
                        <span className="inline-block px-1.5 py-0.5 rounded bg-primary-50 text-primary-600 font-medium mr-1">
                          {docTypeLabels[doc.documentType] || 'Document'}
                        </span>
                      )}
                      <span className="text-gray-400">detected type</span>
                    </p>
                  </div>
                  <button
                    onClick={() => handleViewDocument(doc.id)}
                    className="p-2 text-gray-400 hover:text-primary-600 transition-colors"
                    title="View document"
                  >
                    <ExternalLink className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => deleteMutation.mutate(doc.id)}
                    className="p-2 text-gray-400 hover:text-red-500 transition-colors"
                    title="Remove document"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </li>
                )),
              ])}
            </ul>
          )}
        </div>

        {/* Slim no-reimbursement opt-out */}
        <label className="flex items-center gap-3 cursor-pointer bg-white rounded-2xl border border-gray-200 px-4 py-3 shadow-sm">
          <input
            type="checkbox"
            checked={false}
            onChange={() => setNoReimbursementValue(true)}
            className="rounded border-gray-300 text-primary-600 focus:ring-primary-500 h-4 w-4"
          />
          <span className="text-sm text-gray-500">I didn't travel / don't need reimbursement</span>
        </label>

        {/* Last analysis failed — say why and what to do, never silently move on */}
        {analysisFailure && (
          <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3">
            <div className="flex items-start gap-2">
              <AlertCircle className="w-5 h-5 text-red-500 flex-shrink-0 mt-0.5" />
              <div className="text-sm">
                <p className="font-semibold text-red-800">We couldn't build your trips</p>
                <p className="text-red-700 mt-0.5">{analysisFailure.message}</p>
                {analysisFailure.unreadable.length > 0 && (
                  <ul className="mt-1.5 text-red-700 list-disc pl-4">
                    {analysisFailure.unreadable.map((d) => (
                      <li key={d.docId}>{d.filename} — remove it below and upload a screenshot or photo instead</li>
                    ))}
                  </ul>
                )}
                <p className="text-red-600 text-xs mt-1.5">Nothing was lost — your documents are still here. Fix the file if needed, then tap "Build my trips" again.</p>
              </div>
            </div>
          </div>
        )}

        {/* Footer CTA — locked while project ongoing, "Build my trips" once ended/unlocked */}
        {aiUnlocked ? (
          <div className="pt-1">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm text-gray-500">Ready to build trips</p>
                <p className="font-bold text-gray-900">
                  {travelDocs.length} travel document{travelDocs.length === 1 ? '' : 's'}
                  {receiptDocs.length > 0 && <span className="text-gray-400 font-normal text-sm"> + {receiptDocs.length} receipt{receiptDocs.length === 1 ? '' : 's'}</span>}
                </p>
              </div>
              <button
                onClick={() => setShowConfirmModal(true)}
                disabled={travelDocs.length === 0 || consolidating}
                className="px-6 py-3.5 rounded-2xl font-semibold text-white bg-gradient-to-r from-primary-600 to-fuchsia-500 shadow-lg disabled:opacity-50 flex items-center gap-2 transition-opacity flex-shrink-0"
              >
                {consolidating ? 'Analyzing…' : (<>Build my trips <ArrowRight className="w-5 h-5" /></>)}
              </button>
            </div>
            {travelDocs.length === 0 && (
              <p className="text-xs text-gray-400 mt-2">Upload at least one ticket or booking confirmation to continue.</p>
            )}
          </div>
        ) : (
          <>
            <div className="flex items-center gap-3 bg-white rounded-2xl border border-gray-200 px-4 py-3 shadow-sm">
              <Lock className="w-4 h-4 text-amber-500 flex-shrink-0" />
              <span className="text-sm text-gray-600">
                Trips are built automatically once the project ends. Keep uploading until then.
              </span>
            </div>
            <div className="rounded-2xl bg-gray-100 border border-gray-200 px-4 py-4 flex items-center justify-center gap-2 text-gray-400">
              <Lock className="w-4 h-4" />
              <span className="text-sm font-semibold">Available when project ends · {formatDate(data.project.endDate)}</span>
            </div>
          </>
        )}

        {/* Confirmation Modal */}
        {showConfirmModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
            <div className="bg-white rounded-2xl shadow-xl max-w-md w-full mx-4 p-6">
              <h3 className="text-lg font-semibold text-gray-900 mb-3">Before you continue</h3>
              <p className="text-sm text-gray-600 mb-6">
                Did you upload all documents you have? If you also have documents on another device, it's better to upload them first before continuing so the AI has the best possible understanding of your whole journey.
              </p>
              <div className="flex gap-3 justify-end">
                <Button variant="secondary" onClick={() => setShowConfirmModal(false)}>
                  Go back
                </Button>
                <Button onClick={() => { setShowConfirmModal(false); handleContinue(); }}>
                  Yes, continue
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
      )}
    </>
  );
}

// Warning type for the persistent warnings system
interface PersistentWarning {
  id: string;
  type: 'error' | 'warning' | 'info' | 'notification' | 'success';
  message: string;
  dismissible: boolean;
}

function Step2CheckData({
  data,
  token,
  onBack,
  onNext,
  aiWarnings = [],
  focusItemId = null,
  onFocusHandled,
}: {
  data: ParticipantAuthResponse;
  token: string;
  onBack: () => void;
  onNext: () => void;
  aiWarnings?: string[];
  focusItemId?: string | null;
  onFocusHandled?: () => void;
}) {
  const queryClient = useQueryClient();
  const [showAddTravelModal, setShowAddTravelModal] = useState(false);
  // The flight whose "Upload now" button was pressed (the boarding pass is attached to it)
  const [boardingPassUploadItem, setBoardingPassUploadItem] = useState<TravelItem | null>(null);
  const [participantNote, setParticipantNote] = useState(data.participant.participantNote || '');
  const [noteEdited, setNoteEdited] = useState(false);
  const [viewingDocument, setViewingDocument] = useState<Document | null>(null);
  const [dismissedWarnings, setDismissedWarnings] = useState<Set<string>>(new Set());
  const [missingBoardingPassItem, setMissingBoardingPassItem] = useState<TravelItem | null>(null);
  const [deleteConfirmItem, setDeleteConfirmItem] = useState<TravelItem | null>(null);
  const [deleteWithDocuments, setDeleteWithDocuments] = useState(false);
  const [showReuploadWarning, setShowReuploadWarning] = useState(false);
  const [rebuilding, setRebuilding] = useState(false);

  // Rebuild trips from the current documents without leaving Step 2
  const rebuildNow = async () => {
    setShowReuploadWarning(false);
    setRebuilding(true);
    try {
      const result = await participantApi.consolidateJourney(token, { fresh: true });
      await queryClient.refetchQueries({ queryKey: ['participant-auth'] });
      if (result.unreadableDocuments && result.unreadableDocuments.length > 0) {
        toast(`Rebuilt, but ${result.unreadableDocuments.length} file(s) could not be read`, { icon: '⚠️' });
      } else {
        toast.success('Your trips were rebuilt from your documents');
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : 'Rebuilding failed. Please try again.');
    } finally {
      setRebuilding(false);
    }
  };
  // Imperative handle to jump the trips carousel (e.g. to the first unconfirmed trip)
  const carouselApiRef = useRef<{ goTo: (i: number) => void } | null>(null);

  // When Step 3's "Fix" link sends the user here, open the slide with that trip
  useEffect(() => {
    if (!focusItemId) return;
    const groups = groupTravelItemsByBooking(data.travelItems);
    const idx = groups.findIndex((g) => g.items.some((i) => i.id === focusItemId));
    if (idx >= 0) carouselApiRef.current?.goTo(idx);
    onFocusHandled?.();
  }, [focusItemId, data.travelItems, onFocusHandled]);

  // Calculate unlinked documents (uploaded but not connected to any travel item)
  // Exclude FLIGHT_BOARDING_PASS since they're associated with flights by type, not direct link
  // Include both primary documentId and additionalDocumentIds in the linked set
  const linkedDocIds = useMemo(() => {
    const ids = new Set<string>();
    data.travelItems.forEach(t => {
      if (t.documentId) ids.add(t.documentId);
      if (t.additionalDocumentIds) {
        try {
          const additionalIds = JSON.parse(t.additionalDocumentIds) as string[];
          additionalIds.forEach(id => ids.add(id));
        } catch {
          // Ignore invalid JSON
        }
      }
    });
    return ids;
  }, [data.travelItems]);
  const unlinkedDocs = data.documents.filter(d =>
    !linkedDocIds.has(d.id) && !isNonTripDocument(d)
  );
  const hasUnlinkedDocs = unlinkedDocs.length > 0;

  const noteMutation = useMutation({
    mutationFn: (note: string) => participantApi.updateNote(token, note),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['participant-auth'] });
      setNoteEdited(false);
      toast.success('Note saved');
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, updates }: { id: string; updates: Partial<TravelItem> }) =>
      participantApi.updateTravelItem(token, id, updates),
    // Optimistic update for instant UI feedback
    onMutate: async ({ id, updates }) => {
      // Cancel any outgoing refetches
      await queryClient.cancelQueries({ queryKey: ['participant-auth'] });
      // Snapshot the previous value
      const previousData = queryClient.getQueryData(['participant-auth']);
      // Optimistically update the cache
      queryClient.setQueryData(['participant-auth'], (old: typeof data | undefined) => {
        if (!old) return old;
        return {
          ...old,
          travelItems: old.travelItems.map((item: TravelItem) =>
            item.id === id ? { ...item, ...updates } : item
          ),
        };
      });
      return { previousData };
    },
    onError: (_err, _variables, context) => {
      // Revert to previous data on error
      if (context?.previousData) {
        queryClient.setQueryData(['participant-auth'], context.previousData);
      }
      toast.error('Failed to update travel item');
    },
    onSuccess: () => {
      // Refetch after success so Cost Breakdown gets the server-calculated amountEur
      queryClient.invalidateQueries({ queryKey: ['participant-auth'] });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: ({ id, deleteDocuments }: { id: string; deleteDocuments: boolean }) =>
      participantApi.deleteTravelItem(token, id, deleteDocuments),
    // Optimistic delete for instant UI feedback
    onMutate: async ({ id, deleteDocuments: shouldDeleteDocs }) => {
      // Cancel any outgoing refetches
      await queryClient.cancelQueries({ queryKey: ['participant-auth'] });
      // Snapshot the previous value
      const previousData = queryClient.getQueryData(['participant-auth']);

      // Get the item to find linked document IDs
      const itemToDelete = data.travelItems.find(t => t.id === id);
      const docIdsToRemove: string[] = [];
      if (shouldDeleteDocs && itemToDelete) {
        if (itemToDelete.documentId) docIdsToRemove.push(itemToDelete.documentId);
        if (itemToDelete.additionalDocumentIds) {
          try {
            const additionalIds = JSON.parse(itemToDelete.additionalDocumentIds) as string[];
            docIdsToRemove.push(...additionalIds);
          } catch { /* ignore */ }
        }
      }

      // Optimistically remove from the cache
      queryClient.setQueryData(['participant-auth'], (old: typeof data | undefined) => {
        if (!old) return old;

        // Also optimistically update reimbursement summary
        const deletedItem = old.travelItems.find((item: TravelItem) => item.id === id);
        const deletedAmount = deletedItem && !deletedItem.excludedFromReimbursement
          ? (deletedItem.amountEur || 0) + (deletedItem.luggageAmountEur || 0)
          : 0;
        const newTotalEur = Math.max(0, (old.reimbursementSummary?.totalEur || 0) - deletedAmount);
        const maxAllowed = old.reimbursementSummary?.maxReimbursementAllowed || 0;
        const remaining = old.travelItems.filter((item: TravelItem) => item.id !== id);
        const newAmountToReimburse = computePayable({
          travelEur: newTotalEur,
          allowanceInsideCap: 0,
          allowanceOnTop: old.reimbursementSummary?.greenTravelExtraEur || 0,
          maxReimbursement: maxAllowed,
          hasMultiPersonBooking: remaining.some((i: TravelItem) => (i.numberOfPassengers ?? 0) > 1),
        }).total;

        return {
          ...old,
          travelItems: old.travelItems.filter((item: TravelItem) => item.id !== id),
          // Also remove documents if requested
          documents: shouldDeleteDocs
            ? old.documents.filter((doc: Document) => !docIdsToRemove.includes(doc.id))
            : old.documents,
          reimbursementSummary: old.reimbursementSummary ? { ...old.reimbursementSummary, totalEur: newTotalEur, amountToReimburse: newAmountToReimburse } : null,
        };
      });
      return { previousData };
    },
    onError: (_err, _variables, context) => {
      // Revert to previous data on error
      if (context?.previousData) {
        queryClient.setQueryData(['participant-auth'], context.previousData);
      }
      toast.error('Failed to remove travel item');
    },
    onSuccess: (_data, variables) => {
      toast.success(variables.deleteDocuments
        ? 'Travel item and linked documents removed'
        : 'Travel item removed');
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['participant-auth'] });
    },
  });

  const toggleCheckedMutation = useMutation({
    mutationFn: (id: string) => {
      console.log('[Mutation] toggleCheckedMutation called with id:', id, 'token:', token ? 'present' : 'missing');
      return participantApi.toggleTravelItemChecked(token, id);
    },
    // Optimistic update for instant UI feedback
    onMutate: async (id) => {
      console.log('[Mutation] onMutate called for id:', id);
      // Cancel any outgoing refetches
      await queryClient.cancelQueries({ queryKey: ['participant-auth'] });
      // Snapshot the previous value
      const previousData = queryClient.getQueryData(['participant-auth']) as ParticipantAuthResponse | undefined;
      // Optimistically toggle the checked state
      queryClient.setQueryData(['participant-auth'], (old: ParticipantAuthResponse | undefined) => {
        if (!old) return old;
        return {
          ...old,
          travelItems: old.travelItems.map((item: TravelItem) =>
            item.id === id ? { ...item, checked: !item.checked } : item
          ),
        };
      });
      return { previousData };
    },
    onError: (_err, _id, context) => {
      // Revert to previous data on error
      if (context?.previousData) {
        queryClient.setQueryData(['participant-auth'], context.previousData);
      }
      toast.error('Failed to update confirmation status');
    },
    onSuccess: (updatedItem) => {
      // Update the cache with the server response to ensure consistency
      queryClient.setQueryData(['participant-auth'], (old: ParticipantAuthResponse | undefined) => {
        if (!old) return old;
        return {
          ...old,
          travelItems: old.travelItems.map((item: TravelItem) =>
            item.id === updatedItem.id ? { ...item, checked: updatedItem.checked } : item
          ),
        };
      });
    },
  });

  const unlinkDocumentMutation = useMutation({
    mutationFn: ({ travelItemId, documentId }: { travelItemId: string; documentId: string }) =>
      participantApi.unlinkDocumentFromTravelItem(token, travelItemId, documentId),
    // Optimistic update for instant UI feedback
    onMutate: async ({ travelItemId, documentId }) => {
      await queryClient.cancelQueries({ queryKey: ['participant-auth'] });
      const previousData = queryClient.getQueryData(['participant-auth']);
      // Optimistically remove the document link from the travel item
      queryClient.setQueryData(['participant-auth'], (old: typeof data | undefined) => {
        if (!old) return old;
        return {
          ...old,
          travelItems: old.travelItems.map((item: TravelItem) => {
            if (item.id !== travelItemId) return item;
            // Check if it's the primary document
            if (item.documentId === documentId) {
              return { ...item, documentId: null };
            }
            // Check if it's an additional document
            if (item.additionalDocumentIds) {
              try {
                const ids = JSON.parse(item.additionalDocumentIds) as string[];
                const newIds = ids.filter(id => id !== documentId);
                return {
                  ...item,
                  additionalDocumentIds: newIds.length > 0 ? JSON.stringify(newIds) : null,
                };
              } catch {
                return item;
              }
            }
            return item;
          }),
        };
      });
      return { previousData };
    },
    onError: (_err, _variables, context) => {
      if (context?.previousData) {
        queryClient.setQueryData(['participant-auth'], context.previousData);
      }
      toast.error('Failed to unlink document');
    },
    onSuccess: () => {
      toast.success('Document unlinked');
    },
  });

  // Generate persistent warnings based on data analysis
  const warnings = useMemo((): PersistentWarning[] => {
    const w: PersistentWarning[] = [];

    // (Per-trip confirmation progress is shown on the "Total to claim" card,
    // so no separate "review each item" banner is pushed here.)

    // AI consolidation warnings are internal notes for reviewers, not shown to participants

    // Check for missing boarding passes for flights
    const hasFlights = data.travelItems.some(t => t.modeOfTransport === 'PLANE');
    const hasBoardingPass = data.documents.some(isFlightProof);
    if (hasFlights && !hasBoardingPass) {
      w.push({
        id: 'missing-boarding-pass',
        type: 'warning',
        message: data.requireAirlineDeclaration
          ? 'You have flight travel items but no boarding pass uploaded. Please upload your boarding pass(es), or a declaration from the airline that you took the flight.'
          : 'You have flight travel items but no boarding pass uploaded. Please upload your boarding pass(es) or add a declaration.',
        dismissible: true,
      });
    }

    // Check for travel items without documents
    const itemsWithoutDocs = data.travelItems.filter(t => !t.documentId);
    if (itemsWithoutDocs.length > 0) {
      w.push({
        id: 'items-without-docs',
        type: 'warning',
        message: `${itemsWithoutDocs.length} travel item(s) don't have a corresponding document. Please upload supporting documents.`,
        dismissible: true,
      });
    }

    // Check if AI-detected home country differs from registered country
    // This uses AI reasoning based on travel patterns (return flights, round-trip origins, etc.)
    if (data.participant.detectedHomeCountry &&
        !sameCountry(data.participant.detectedHomeCountry, data.participant.country)) {
      w.push({
        id: 'country-mismatch',
        type: 'warning',
        message: `Based on your travel documents, it appears you traveled from ${data.participant.detectedHomeCountry}, but your registered country is ${normalizeCountryName(data.participant.country)}. ${data.participant.homeCountryReasoning ? `(${data.participant.homeCountryReasoning})` : ''} Please verify this is correct.`,
        dismissible: true,
      });
    }

    // Without a purchase date on the ticket, the exchange rate of the travel date is used (no action needed)
    const autoFilledItems = data.travelItems.filter(t => t.purchaseDateAutoFilled);
    if (autoFilledItems.length > 0) {
      w.push({
        id: 'auto-filled-purchase-date',
        type: 'info',
        message: `${autoFilledItems.length} ticket(s) show no purchase date, so the exchange rate of the travel date is used. You can change the purchase date if you know it.`,
        dismissible: true,
      });
    }

    return w;
  }, [data, aiWarnings]);

  // Filter out dismissed warnings
  const visibleWarnings = warnings.filter(w => !dismissedWarnings.has(w.id));

  const dismissWarning = (id: string) => {
    setDismissedWarnings(prev => new Set([...prev, id]));
  };

  // Auto-dismiss AI warnings when issues are fixed
  useEffect(() => {
    // Check if there are any "Unknown" locations or 0 amounts left
    const hasUnknownLocations = data.travelItems.some(
      t => t.fromLocation?.toLowerCase() === 'unknown' || t.toLocation?.toLowerCase() === 'unknown'
    );
    const hasZeroAmounts = data.travelItems.some(t => t.amountOriginal === 0);

    // Auto-dismiss AI warnings about unknown locations if all are filled
    if (!hasUnknownLocations) {
      aiWarnings.forEach((warning, index) => {
        const warningLower = warning.toLowerCase();
        if (warningLower.includes('unknown') || warningLower.includes('location') || warningLower.includes('could not determine')) {
          dismissWarning(`ai-warning-${index}`);
        }
      });
    }

    // Auto-dismiss AI warnings about amounts if all are filled
    if (!hasZeroAmounts) {
      aiWarnings.forEach((warning, index) => {
        const warningLower = warning.toLowerCase();
        if (warningLower.includes('amount') || warningLower.includes('price') || warningLower.includes('€0') || warningLower.includes('0 eur')) {
          dismissWarning(`ai-warning-${index}`);
        }
      });
    }
  }, [data.travelItems, aiWarnings]);

  return (
    <div className="space-y-6">
      {/* Persistent Warnings Section */}
      {visibleWarnings.length > 0 && (
        <div className="space-y-3">
          {visibleWarnings.map((warning) => {
            // Use different icons based on type
            const IconComponent = warning.type === 'success' ? CheckCircle
              : warning.type === 'notification' ? Info
              : AlertTriangle;

            return (
              <div
                key={warning.id}
                className={clsx(
                  'p-4 rounded-xl flex items-start gap-3 border',
                  warning.type === 'error' && 'bg-red-50 border-red-200',
                  warning.type === 'warning' && 'bg-amber-50 border-amber-200',
                  warning.type === 'info' && 'bg-blue-50 border-blue-200',
                  warning.type === 'notification' && 'bg-indigo-50 border-indigo-200',
                  warning.type === 'success' && 'bg-emerald-50 border-emerald-200'
                )}
              >
                <IconComponent
                  className={clsx(
                    'w-5 h-5 flex-shrink-0 mt-0.5',
                    warning.type === 'error' && 'text-red-500',
                    warning.type === 'warning' && 'text-amber-500',
                    warning.type === 'info' && 'text-blue-500',
                    warning.type === 'notification' && 'text-indigo-500',
                    warning.type === 'success' && 'text-emerald-500'
                  )}
                />
                <div className="flex-1">
                  <p
                    className={clsx(
                      'text-sm font-medium',
                      warning.type === 'error' && 'text-red-800',
                      warning.type === 'warning' && 'text-amber-800',
                      warning.type === 'info' && 'text-blue-800',
                      warning.type === 'notification' && 'text-indigo-800',
                      warning.type === 'success' && 'text-emerald-800'
                    )}
                  >
                    {warning.message}
                  </p>
                </div>
                {warning.dismissible && (
                  <button
                    onClick={() => dismissWarning(warning.id)}
                    className={clsx(
                      'p-1 rounded-full hover:bg-white/50 transition-colors',
                      warning.type === 'error' && 'text-red-400 hover:text-red-600',
                      warning.type === 'warning' && 'text-amber-400 hover:text-amber-600',
                      warning.type === 'info' && 'text-blue-400 hover:text-blue-600',
                      warning.type === 'notification' && 'text-indigo-400 hover:text-indigo-600',
                      warning.type === 'success' && 'text-emerald-400 hover:text-emerald-600'
                    )}
                    title="Dismiss"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Gradient total card */}
      {data.travelItems.length > 0 && (() => {
        const confirmedCount = data.travelItems.filter((i) => i.checked).length;
        const totalItems = data.travelItems.length;
        // Trips that are not reimbursed (excluded by the participant or the organisation) don't count
        const totalEur = data.travelItems
          .filter((i) => !i.excludedFromReimbursement)
          .reduce((s, i) => s + (i.amountEur || 0) + (i.luggageAmountEur || 0), 0);
        const greenTravelExtraEur = data.reimbursementSummary?.greenTravelExtraEur || 0;
        // Route label: origin ⇄ turnaround for round trips, origin → destination otherwise
        const sorted = [...data.travelItems].sort(
          (a, b) => new Date(a.departureDate).getTime() - new Date(b.departureDate).getTime()
        );
        const origin = sorted[0]?.fromLocation;
        const finalDest = sorted[sorted.length - 1]?.toLocation;
        let turnaround = finalDest;
        if (data.project.startDate && data.project.endDate) {
          const mid = new Date(
            (new Date(data.project.startDate).getTime() + new Date(data.project.endDate).getTime()) / 2
          );
          const outbound = sorted.filter((i) => new Date(i.departureDate) <= mid);
          if (outbound.length) turnaround = outbound[outbound.length - 1].toLocation;
        }
        const isRound = !!origin && origin === finalDest;
        const routeLabel = origin ? (isRound ? `${origin} ⇄ ${turnaround}` : `${origin} → ${finalDest}`) : '';
        return (
          <div className="rounded-3xl p-6 text-white bg-gradient-to-br from-primary-600 to-fuchsia-500 shadow-lg">
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm text-white/85 font-medium truncate">
                Total to claim{routeLabel && ` · ${routeLabel}`}
              </p>
              <span className="px-2.5 py-1 rounded-full bg-white/15 text-xs font-semibold whitespace-nowrap">
                {confirmedCount}/{totalItems} confirmed
              </span>
            </div>
            <p className="text-4xl font-bold mt-2">{formatCurrency(totalEur + greenTravelExtraEur)}</p>
            {greenTravelExtraEur > 0 && (
              <p className="text-xs text-white/80 mt-1">
                Travel {formatCurrency(totalEur)} + green travel extra {formatCurrency(greenTravelExtraEur)}
              </p>
            )}
            <div className="flex gap-1.5 mt-4">
              {data.travelItems.map((it) => (
                <div
                  key={it.id}
                  className={clsx('h-1.5 flex-1 rounded-full transition-colors', it.checked ? 'bg-emerald-400' : 'bg-white/30')}
                />
              ))}
            </div>
          </div>
        );
      })()}

      {/* Trips carousel — one trip per slide, cost summary as the final slide */}
      {data.travelItems.length > 0 ? (
        <div>
          <div className="flex items-center justify-between mb-2 px-1">
            <p className="text-base font-bold text-gray-900">AI-generated trips</p>
            <button
              type="button"
              onClick={() => setShowReuploadWarning(true)}
              className="text-xs font-semibold text-primary-600 hover:text-primary-700 underline underline-offset-2"
            >
              Regenerate my trips
            </button>
          </div>
          {(() => {
            const groups = groupTravelItemsByBooking(data.travelItems);
            const tripSlides = groups.map((group) => {
              const renderCard = (item: TravelItem) => (
                <TravelItemCard
                  key={item.id}
                  item={item}
                  allTravelItems={data.travelItems}
                  documents={data.documents}
                  declarationsOfTravel={data.declarationsOfTravel || []}
                  token={token}
                  onUpdate={(updates) =>
                    updateMutation.mutate({ id: item.id, updates })
                  }
                  onDelete={() => {
                    setDeleteConfirmItem(item);
                    setDeleteWithDocuments(false);
                  }}
                  onToggleChecked={() => toggleCheckedMutation.mutate(item.id)}
                  onUploadBoardingPass={() => setBoardingPassUploadItem(item)}
                  declarationsAllowed={!data.requireAirlineDeclaration}
                  onViewDocument={setViewingDocument}
                  onUnlinkDocument={(docId) =>
                    unlinkDocumentMutation.mutate({ travelItemId: item.id, documentId: docId })
                  }
                  onMissingBoardingPass={() => setMissingBoardingPassItem(item)}
                />
              );

              // Single-item "groups" render as a plain card (unchanged behaviour)
              if (group.items.length < 2) {
                return { key: group.items[0].id, node: renderCard(group.items[0]) };
              }

              // Multi-leg booking — wrap the legs together so it's clear they
              // belong to one purchase (and the price is counted only once).
              const isRoundTrip = group.items.some((i) => i.amountIncludedInRoundTrip);
              return {
                key: group.key,
                node: (
                  <div className="rounded-2xl border-2 border-purple-200 bg-purple-50/40 p-3 sm:p-4">
                    <div className="flex items-center gap-2 mb-3 px-1">
                      <Repeat className="w-4 h-4 text-purple-600" />
                      <span className="text-sm font-semibold text-purple-800">
                        {isRoundTrip ? 'Round-trip booking' : 'Multi-leg booking'}
                      </span>
                      <span className="text-xs text-purple-500">
                        · {group.items.length} legs · price counted once
                      </span>
                    </div>
                    <div className="space-y-4">
                      {group.items.map((item) => renderCard(item))}
                    </div>
                  </div>
                ),
              };
            });

            // Final slide: cost-breakdown "receipt"
            const total = data.travelItems
              .filter((item) => !item.excludedFromReimbursement)
              .reduce((sum, item) => sum + (item.amountEur || 0) + (item.luggageAmountEur || 0), 0);
            const max = data.maxReimbursementForCountry;
            const greenExtra = data.greenTravelExtra;
            const allowanceOnTop = greenExtra ? greenExtra.foodEur + greenExtra.accommodationEur : 0;
            const hasMultiPerson = data.travelItems.some((i) => (i.numberOfPassengers ?? 0) > 1);
            const payable = computePayable({
              travelEur: total,
              allowanceInsideCap: 0,
              allowanceOnTop,
              maxReimbursement: max ?? 0,
              hasMultiPersonBooking: hasMultiPerson,
            });
            const willReceive = payable.total;
            const receiptCount = data.documents.filter(isReceiptDocument).length;
            const receiptSlide = {
              key: '__cost_breakdown__',
              node: (
                <div className="rounded-2xl bg-white border border-gray-100 shadow-sm p-5">
                  <h4 className="font-bold text-gray-900 mb-3 flex items-center gap-2">
                    <Ticket className="w-4 h-4 text-primary-500" /> Cost breakdown
                  </h4>
                  <div className="space-y-1.5 mb-3">
                    {data.travelItems.map((item) => (
                      <div key={item.id} className="flex justify-between gap-3 text-sm">
                        <span className="text-gray-600 truncate min-w-0">
                          {item.fromLocation} → {item.toLocation}
                          <span className="text-gray-400"> · {item.modeOfTransport.toLowerCase()}</span>
                        </span>
                        <span className="font-medium text-gray-900 whitespace-nowrap flex-shrink-0">
                          {item.excludedFromReimbursement ? (
                            <span className="text-gray-400 text-xs italic">not claimed</span>
                          ) : item.amountIncludedInRoundTrip ? (
                            <span className="text-gray-400 text-xs italic">incl.</span>
                          ) : (
                            <>
                              {formatCurrency((item.amountEur || 0) + (item.luggageAmountEur || 0))}
                              {item.luggageAmountEur ? <span className="text-[11px] text-sky-600 ml-1">+lugg.</span> : null}
                            </>
                          )}
                        </span>
                      </div>
                    ))}
                  </div>
                  {greenExtra && allowanceOnTop > 0 && (
                    <div className="space-y-1.5 mb-3 pt-2 border-t border-dashed border-gray-200">
                      <p className="text-[11px] font-semibold tracking-wide uppercase text-emerald-700">
                        Green travel extra · added by {data.project.organisation?.name || 'the organisation'}
                      </p>
                      {greenExtra.foodEur > 0 && (
                        <div className="flex justify-between gap-3 text-sm">
                          <span className="text-gray-600">Food</span>
                          <span className="font-medium text-gray-900">{formatCurrency(greenExtra.foodEur)}</span>
                        </div>
                      )}
                      {greenExtra.accommodationEur > 0 && (
                        <div className="flex justify-between gap-3 text-sm">
                          <span className="text-gray-600">Accommodation</span>
                          <span className="font-medium text-gray-900">{formatCurrency(greenExtra.accommodationEur)}</span>
                        </div>
                      )}
                      {greenExtra.note && <p className="text-xs text-gray-400 italic">“{greenExtra.note}”</p>}
                    </div>
                  )}
                  {data.greenTravel && !(greenExtra && allowanceOnTop > 0) && (
                    <div className="mb-3 pt-2 border-t border-dashed border-gray-200 flex justify-between gap-3 text-sm">
                      <span className="text-gray-600">
                        Food &amp; accommodation
                        <span className="block text-[11px] text-gray-400">
                          {receiptCount} receipt{receiptCount === 1 ? '' : 's'} uploaded · amount decided by {data.project.organisation?.name || 'your organisation'}
                        </span>
                      </span>
                      <span className="text-emerald-700 text-xs font-medium whitespace-nowrap">to be added</span>
                    </div>
                  )}
                  <div className="border-t border-gray-200 my-3" />
                  <div className="flex items-end justify-between gap-3">
                    <div>
                      <p className="text-xs text-gray-500">{allowanceOnTop > 0 ? 'Travel costs' : 'Total travel costs'}</p>
                      <p className="text-xl font-bold text-gray-900">{formatCurrency(total)}</p>
                      {max != null && (
                        <p className="text-xs text-blue-600 font-medium mt-0.5">
                          max {formatCurrency(max)}{allowanceOnTop > 0 ? ` + ${formatCurrency(allowanceOnTop)} on top` : ''}
                        </p>
                      )}
                    </div>
                    <div className="text-right">
                      <p className="text-xs text-gray-500">You'll receive</p>
                      <p className="text-2xl font-bold text-emerald-600">{formatCurrency(willReceive)}</p>
                    </div>
                  </div>
                  <p className="text-[11px] text-gray-400 mt-3">
                    Final reimbursement is subject to project rules and cannot exceed the maximum allowed for your country.
                  </p>
                </div>
              ),
            };

            return (
              <TravelSwipeCarousel
                slides={[...tripSlides, receiptSlide]}
                tripCount={tripSlides.length}
                apiRef={carouselApiRef}
              />
            );
          })()}
        </div>
      ) : (
        <Card>
          <CardContent className="text-center py-8">
            <AlertCircle className="w-12 h-12 text-amber-400 mx-auto mb-4" />
            <p className="text-gray-600 mb-4">
              No travel items detected. Please upload your travel documents or add them manually.
            </p>
            <Button onClick={() => setShowAddTravelModal(true)}>
              <Plus className="w-4 h-4 mr-2" />
              Add Travel Manually
            </Button>
          </CardContent>
        </Card>
      )}

      {rebuilding && <ConsolidationLoading documentCount={data.documents.filter((d) => !isReceiptDocument(d)).length} />}

      {/* Food & accommodation receipts — separate from trips, organiser decides the amount */}
      {data.greenTravel && <ReceiptsCard data={data} token={token} />}

      {/* Add a trip manually (also links loose documents) */}
      <button
        type="button"
        onClick={() => setShowAddTravelModal(true)}
        className={clsx(
          'w-full border-2 border-dashed border-primary-200 rounded-2xl py-3.5 text-primary-600 font-semibold text-sm hover:bg-primary-50 transition-colors flex items-center justify-center gap-1.5',
          hasUnlinkedDocs && 'ring-2 ring-amber-400 ring-offset-2 animate-pulse'
        )}
      >
        <Plus className="w-4 h-4" />
        Add a trip manually
        {hasUnlinkedDocs && (
          <span className="ml-1 px-2 py-0.5 bg-amber-100 text-amber-800 text-xs font-bold rounded-full">
            {unlinkedDocs.length} unlinked
          </span>
        )}
      </button>

      {/* Navigation — per-trip confirm only; Continue unlocks when all confirmed */}
      {data.travelItems.length > 0 && (
        <div className="flex items-stretch gap-3">
          <button
            type="button"
            onClick={() => {
              if (data.travelItems.length > 0) {
                setShowReuploadWarning(true);
              } else {
                onBack();
              }
            }}
            className="w-14 rounded-2xl bg-white border border-gray-200 flex items-center justify-center text-gray-600 hover:bg-gray-50 transition-colors flex-shrink-0"
            aria-label="Back to upload"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          {(() => {
            const allChecked = data.travelItems.every((item) => item.checked);
            const confirmedCount = data.travelItems.filter((item) => item.checked).length;
            return (
              <button
                type="button"
                onClick={() => {
                  if (!allChecked) {
                    // Jump the carousel to the first trip that still needs confirming
                    const groups = groupTravelItemsByBooking(data.travelItems);
                    const idx = groups.findIndex((g) => g.items.some((i) => !i.checked));
                    if (idx >= 0) carouselApiRef.current?.goTo(idx);
                    toast.error(`Please confirm each trip — ${data.travelItems.length - confirmedCount} to go.`);
                    return;
                  }
                  onNext();
                }}
                className={clsx(
                  'flex-1 rounded-2xl py-3.5 font-semibold text-white transition-colors flex items-center justify-center gap-2',
                  allChecked
                    ? 'bg-gradient-to-r from-primary-600 to-fuchsia-500 hover:opacity-95'
                    : 'bg-gray-900 hover:bg-gray-800'
                )}
              >
                {allChecked ? 'Continue to bank details' : `Confirm all (${confirmedCount}/${data.travelItems.length})`}
                <ChevronRight className="w-4 h-4" />
              </button>
            );
          })()}
        </div>
      )}

      {/* Eligibility guidance */}
      <div className="p-4 bg-blue-50 border border-blue-200 rounded-xl">
        <p className="text-sm text-blue-800">
          <strong>Important:</strong> Please only add travel items that are eligible for Erasmus+ reimbursement. This includes travel from your home country to the project location and back, within the approved project and travel dates. Do not add trips to other destinations, extra days, or personal travel.
        </p>
      </div>

      {/* Participant Note */}
      <div className="p-4 bg-white border border-gray-200 rounded-2xl shadow-sm">
        <h4 className="font-semibold text-gray-900 mb-2 flex items-center gap-2">
          <FileText className="w-4 h-4 text-gray-400" />
          Add a note (optional)
        </h4>
        <p className="text-sm text-gray-500 mb-3">
          Special circumstances to explain (missed a bus, lost a ticket, alternative route)? The project team will see this.
        </p>
        <textarea
          className="w-full p-3 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-primary-500 focus:border-transparent"
          rows={3}
          placeholder="Example: I missed the 08:00 bus due to a train delay, so I had to book the 09:30 bus."
          value={participantNote}
          onChange={(e) => {
            setParticipantNote(e.target.value);
            setNoteEdited(true);
          }}
          onBlur={() => {
            if (noteEdited) {
              noteMutation.mutate(participantNote);
            }
          }}
        />
        {noteMutation.isPending && (
          <p className="mt-1 text-xs text-primary-500">Saving...</p>
        )}
      </div>

      {/* Journey overview */}
      {data.travelItems.length > 0 && (
        <div className="p-4 bg-white border border-gray-200 rounded-2xl shadow-sm">
          <h4 className="font-semibold text-gray-900 mb-3 flex items-center gap-2">
            <MapPin className="w-4 h-4 text-gray-400" />
            Journey overview
          </h4>
          <JourneyVisualization
            items={data.travelItems}
            projectStartDate={data.project.startDate}
            projectEndDate={data.project.endDate}
          />
        </div>
      )}

      {/* Add Travel Modal */}
      <AddTravelModal
        isOpen={showAddTravelModal}
        onClose={() => setShowAddTravelModal(false)}
        token={token}
        documents={data.documents}
        travelItems={data.travelItems}
        onViewDocument={setViewingDocument}
        carRatePerKm={data.project.carRatePerKm || 0.22}
      />

      {/* Boarding Pass Upload Modal */}
      <BoardingPassUploadModal
        isOpen={!!boardingPassUploadItem}
        onClose={() => setBoardingPassUploadItem(null)}
        token={token}
        travelItem={boardingPassUploadItem}
      />

      {/* Document View Modal */}
      <DocumentViewModal
        document={viewingDocument}
        token={token}
        onClose={() => setViewingDocument(null)}
      />

      {/* Missing Boarding Pass Modal */}
      {missingBoardingPassItem && (
        <MissingBoardingPassModal
          isOpen={true}
          onClose={() => setMissingBoardingPassItem(null)}
          token={token}
          travelItem={missingBoardingPassItem}
          declarationsAllowed={!data.requireAirlineDeclaration}
          documents={data.documents}
          participantName={`${data.participant.firstName} ${data.participant.lastName}`}
          participantCountry={data.participant.country}
          organisation={data.project.organisation}
          onViewDocument={setViewingDocument}
        />
      )}

      {/* Delete Confirmation Modal */}
      {deleteConfirmItem && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl">
            <div className="flex items-center gap-3 mb-4">
              <div className="p-2 bg-red-100 rounded-full">
                <AlertTriangle className="w-6 h-6 text-red-600" />
              </div>
              <h3 className="text-lg font-semibold text-gray-900">Delete Travel Item?</h3>
            </div>

            <p className="text-gray-600 mb-4">
              Are you sure you want to delete this travel item?
            </p>

            {/* Show travel item details */}
            <div className="p-3 bg-gray-50 rounded-lg mb-4">
              <div className="flex items-center gap-2 text-sm">
                <span className="font-medium">{deleteConfirmItem.fromLocation}</span>
                <ChevronRight className="w-4 h-4 text-gray-400" />
                <span className="font-medium">{deleteConfirmItem.toLocation}</span>
              </div>
              <p className="text-xs text-gray-500 mt-1">
                {deleteConfirmItem.modeOfTransport} • {new Date(deleteConfirmItem.departureDate).toLocaleDateString()}
              </p>
            </div>

            {/* Show linked documents option if there are any */}
            {(() => {
              const linkedDocs: Document[] = [];
              if (deleteConfirmItem.documentId) {
                const doc = data.documents.find(d => d.id === deleteConfirmItem.documentId);
                if (doc) linkedDocs.push(doc);
              }
              if (deleteConfirmItem.additionalDocumentIds) {
                try {
                  const additionalIds = JSON.parse(deleteConfirmItem.additionalDocumentIds) as string[];
                  additionalIds.forEach(id => {
                    const doc = data.documents.find(d => d.id === id);
                    if (doc) linkedDocs.push(doc);
                  });
                } catch { /* ignore */ }
              }

              if (linkedDocs.length > 0) {
                return (
                  <div className="mb-4">
                    <label className="flex items-start gap-3 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={deleteWithDocuments}
                        onChange={(e) => setDeleteWithDocuments(e.target.checked)}
                        className="mt-1 rounded border-gray-300 text-red-600 focus:ring-red-500"
                      />
                      <div>
                        <span className="text-sm font-medium text-gray-700">
                          Also delete linked document{linkedDocs.length > 1 ? 's' : ''}
                        </span>
                        <div className="mt-1 space-y-1">
                          {linkedDocs.map(doc => (
                            <div key={doc.id} className="flex items-center gap-2 text-xs text-gray-500">
                              <FileText className="w-3 h-3" />
                              <span className="truncate">{doc.renamedFilename}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </label>
                  </div>
                );
              }
              return null;
            })()}

            <div className="flex gap-3 justify-end">
              <Button
                variant="secondary"
                onClick={() => {
                  setDeleteConfirmItem(null);
                  setDeleteWithDocuments(false);
                }}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                className="bg-red-600 hover:bg-red-700"
                onClick={() => {
                  deleteMutation.mutate({
                    id: deleteConfirmItem.id,
                    deleteDocuments: deleteWithDocuments,
                  });
                  setDeleteConfirmItem(null);
                  setDeleteWithDocuments(false);
                }}
                loading={deleteMutation.isPending}
              >
                Delete
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Re-upload Warning Modal */}
      {showReuploadWarning && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl">
            <div className="flex items-center gap-3 mb-4">
              <div className="p-2 bg-amber-100 rounded-full">
                <AlertTriangle className="w-6 h-6 text-amber-600" />
              </div>
              <h3 className="text-lg font-semibold text-gray-900">Regenerate your trips?</h3>
            </div>

            <p className="text-gray-600 mb-4">
              The AI will rebuild all your trips from your uploaded documents. Your current trips — including any
              edits — are replaced, and you'll confirm the new ones again.
            </p>

            <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg mb-4">
              <p className="text-sm text-amber-800">
                Missing a document (for example the booking confirmation with the price)? Add it on the upload step
                first — the rebuild there uses the new file too. To add a single trip by hand, use "Add a trip manually".
              </p>
            </div>

            <div className="flex flex-col sm:flex-row gap-2 sm:justify-end">
              <Button variant="secondary" onClick={() => setShowReuploadWarning(false)}>
                Cancel
              </Button>
              <Button
                variant="secondary"
                onClick={() => {
                  setShowReuploadWarning(false);
                  onBack();
                }}
              >
                Add documents first
              </Button>
              <Button variant="primary" onClick={rebuildNow}>
                Rebuild now
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// Group travel items that belong to the same booking (round-trip / multi-leg).
// Legs of one booking share a non-null bookingId. Items without a bookingId,
// or a booking with only one leg, become their own single-item group.
// First-appearance order is preserved so the list keeps its journey ordering.
interface TravelItemGroup {
  key: string;
  items: TravelItem[];
}
function groupTravelItemsByBooking(items: TravelItem[]): TravelItemGroup[] {
  const groups: TravelItemGroup[] = [];
  const byBooking = new Map<string, TravelItemGroup>();
  for (const item of items) {
    const bookingId = item.bookingId || null;
    if (bookingId) {
      let group = byBooking.get(bookingId);
      if (!group) {
        group = { key: `booking-${bookingId}`, items: [] };
        byBooking.set(bookingId, group);
        groups.push(group);
      }
      group.items.push(item);
    } else {
      groups.push({ key: item.id, items: [item] });
    }
  }
  return groups;
}

// Journey Visualization Component - Clean transport-focused design
function JourneyVisualization({ items, projectStartDate, projectEndDate }: {
  items: TravelItem[];
  projectStartDate?: string;
  projectEndDate?: string;
}) {
  // Create visual journey items - expand round-trips into two entries
  interface VisualJourneyItem {
    id: string;
    modeOfTransport: TravelItem['modeOfTransport'];
    fromLocation: string;
    toLocation: string;
    departureDate: string;
    isReturnLeg?: boolean;  // True if this is the return portion of a round-trip
    originalItemId: string; // Reference to the actual travel item
  }

  const visualItems: VisualJourneyItem[] = [];

  items.forEach(item => {
    // Add the outbound/original leg
    visualItems.push({
      id: item.id,
      modeOfTransport: item.modeOfTransport,
      fromLocation: item.fromLocation,
      toLocation: item.toLocation,
      departureDate: item.departureDate,
      isReturnLeg: false,
      originalItemId: item.id,
    });

    // If it's a round-trip, add a virtual return leg
    if (item.isRoundTrip) {
      // For return date, use project end date + 1 day, or estimate from departure
      let returnDate: string;
      if (projectEndDate) {
        const endDate = new Date(projectEndDate);
        endDate.setDate(endDate.getDate() + 1);
        returnDate = endDate.toISOString();
      } else {
        // Fallback: assume return is 7 days after departure
        const depDate = new Date(item.departureDate);
        depDate.setDate(depDate.getDate() + 7);
        returnDate = depDate.toISOString();
      }

      visualItems.push({
        id: `${item.id}-return`,
        modeOfTransport: item.modeOfTransport,
        fromLocation: item.toLocation,  // Swap locations for return
        toLocation: item.fromLocation,
        departureDate: returnDate,
        isReturnLeg: true,
        originalItemId: item.id,
      });
    }
  });

  // Sort items by departure date
  const sortedItems = [...visualItems].sort((a, b) =>
    new Date(a.departureDate).getTime() - new Date(b.departureDate).getTime()
  );

  if (sortedItems.length === 0) return null;

  // Determine midpoint date to separate outbound vs return
  // Use project dates if available, otherwise use median of travel dates
  let midpointDate: Date;
  if (projectStartDate && projectEndDate) {
    const start = new Date(projectStartDate);
    const end = new Date(projectEndDate);
    midpointDate = new Date((start.getTime() + end.getTime()) / 2);
  } else {
    const dates = sortedItems.map(i => new Date(i.departureDate).getTime());
    midpointDate = new Date(dates[Math.floor(dates.length / 2)]);
  }

  // Split into outbound (before/during midpoint) and return (after midpoint)
  const outboundItems = sortedItems.filter(item =>
    new Date(item.departureDate) <= midpointDate
  );
  const returnItems = sortedItems.filter(item =>
    new Date(item.departureDate) > midpointDate
  );

  const renderJourneySection = (sectionItems: VisualJourneyItem[], label: string, isReturn: boolean) => {
    if (sectionItems.length === 0) return null;

    return (
      <div>
        <p className="text-xs font-medium text-gray-400 uppercase tracking-wide mb-2">{label}</p>
        {/* One horizontal line per direction; scrolls sideways if the journey is long */}
        <div className="flex items-center gap-1 flex-nowrap overflow-x-auto pb-1">
          {sectionItems.map((item, index) => {
            const Icon = transportIcons[item.modeOfTransport];
            const iconColor = transportIconColors[item.modeOfTransport];
            const bgColor = transportBgColors[item.modeOfTransport];
            const isLast = index === sectionItems.length - 1;

            return (
              <div key={item.id} className="flex items-center gap-1 flex-shrink-0">
                <div className="flex flex-col items-center w-16 flex-shrink-0">
                  <div className={clsx(
                    'w-8 h-8 rounded-lg flex items-center justify-center border',
                    bgColor,
                    item.isReturnLeg && 'ring-2 ring-purple-300 ring-offset-1'
                  )}>
                    <Icon className={clsx('w-4 h-4', iconColor)} />
                  </div>
                  <p className="text-[11px] text-gray-600 mt-1 font-medium max-w-[64px] truncate text-center">
                    {item.fromLocation}
                  </p>
                  <p className="text-[9px] text-gray-400 leading-tight">
                    {item.isReturnLeg ? 'Return' : formatDate(item.departureDate)}
                  </p>
                </div>

                {/* Connector arrow */}
                <div className="flex items-center flex-shrink-0">
                  <div className="w-4 h-0.5 bg-gray-300" />
                  <div className="w-0 h-0 border-t-[3px] border-t-transparent border-b-[3px] border-b-transparent border-l-[5px] border-l-gray-300" />
                </div>

                {isLast && (
                  <div className="flex flex-col items-center w-16 flex-shrink-0">
                    <div className={clsx(
                      'w-8 h-8 rounded-lg flex items-center justify-center border',
                      isReturn
                        ? 'bg-emerald-50 border-emerald-300 text-emerald-600'
                        : 'bg-gray-50 border-gray-300 text-gray-500'
                    )}>
                      {isReturn ? <CheckCircle className="w-4 h-4" /> : <MapPin className="w-4 h-4" />}
                    </div>
                    <p className="text-[11px] text-gray-600 mt-1 font-medium max-w-[64px] truncate text-center">
                      {item.toLocation}
                    </p>
                    <p className="text-[9px] text-gray-400 leading-tight">
                      {item.isReturnLeg ? 'Return' : formatDate(item.departureDate)}
                    </p>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-3">
      {renderJourneySection(outboundItems, "Outbound", false)}
      {renderJourneySection(returnItems, "Return", true)}
    </div>
  );
}

// Inline upload dropzone for travel items with no linked document
function InlineDocumentUpload({
  token,
  onUpdate,
}: {
  token: string;
  onUpdate: (data: Record<string, unknown>) => void;
}) {
  const queryClient = useQueryClient();
  const [uploading, setUploading] = useState(false);
  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    accept: dropzoneAcceptWithIphonePhotos({
      'application/pdf': ['.pdf'],
      'image/jpeg': ['.jpg', '.jpeg'],
      'image/png': ['.png'],
      'image/webp': ['.webp'],
    }),
    maxFiles: 1,
    maxSize: 10 * 1024 * 1024,
    disabled: uploading,
    onDropRejected: (rejections) => toast.error(rejectionMessage(rejections), { duration: 8000 }),
    onDrop: async (files) => {
      if (files.length === 0) return;
      setUploading(true);
      try {
        const result = await participantApi.uploadDocument(token, files[0]);
        // Link the uploaded document to this travel item
        onUpdate({ documentId: result.document.id });
        await queryClient.refetchQueries({ queryKey: ['participant-auth'] });
        toast.success(result.duplicate ? 'You already uploaded this file. It is now linked to this trip' : 'Document uploaded and linked');
      } catch (err) {
        toast.error(uploadErrorMessage(err, 'Failed to upload document'), { duration: 8000 });
      } finally {
        setUploading(false);
      }
    },
  });

  return (
    <div
      {...getRootProps()}
      className={clsx(
        'p-4 border-2 border-dashed rounded-xl text-center cursor-pointer transition-colors',
        uploading
          ? 'border-gray-300 bg-gray-50 cursor-wait'
          : isDragActive
            ? 'border-primary-400 bg-primary-50'
            : 'border-amber-300 bg-amber-50 hover:border-primary-400 hover:bg-primary-50'
      )}
    >
      <input {...getInputProps()} />
      {uploading ? (
        <div className="flex items-center justify-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin text-primary-500" />
          <span className="text-sm text-primary-600">Uploading...</span>
        </div>
      ) : (
        <div className="flex items-center justify-center gap-2">
          <Upload className="w-4 h-4 text-amber-500" />
          <span className="text-sm text-amber-700">No document linked — click or drag to upload</span>
        </div>
      )}
    </div>
  );
}

// Travel Item Card with boarding pass status
function TravelItemCard({
  item,
  documents,
  declarationsOfTravel,
  allTravelItems,
  token,
  onUpdate,
  onDelete,
  onToggleChecked,
  onUploadBoardingPass,
  onViewDocument,
  onUnlinkDocument,
  onMissingBoardingPass,
  declarationsAllowed = true,
}: {
  item: TravelItem;
  documents: Document[];
  declarationsOfTravel: DeclarationOfTravel[];
  allTravelItems: TravelItem[];
  token: string;
  onUpdate: (updates: Partial<TravelItem>) => void;
  onDelete: () => void;
  onToggleChecked: () => void;
  onUploadBoardingPass: () => void;
  onViewDocument: (doc: Document) => void;
  onUnlinkDocument: (docId: string) => void;
  onMissingBoardingPass: () => void;
  /** False when the project doesn't accept a declaration on honour for a missing boarding pass */
  declarationsAllowed?: boolean;
}) {
  const Icon = transportIcons[item.modeOfTransport];
  const isPlane = item.modeOfTransport === 'PLANE';
  // A signed declaration only stands in for the boarding pass when the project accepts it
  const hasDeclaration = declarationsAllowed && declarationsOfTravel.some(dec => dec.travelItemId === item.id);
  const linkedDocument = documents.find(d => d.id === item.documentId);
  const isNonEurCurrency = item.currencyOriginal !== 'EUR';

  // Get additional linked documents
  const additionalDocuments = useMemo(() => {
    if (!item.additionalDocumentIds) return [];
    try {
      const ids = JSON.parse(item.additionalDocumentIds) as string[];
      return documents.filter(d => ids.includes(d.id));
    } catch {
      return [];
    }
  }, [item.additionalDocumentIds, documents]);

  // All linked documents (primary + additional)
  const allLinkedDocuments = useMemo(() => {
    const docs: Document[] = [];
    if (linkedDocument) docs.push(linkedDocument);
    docs.push(...additionalDocuments);
    return docs;
  }, [linkedDocument, additionalDocuments]);

  // Check if THIS travel item has a boarding pass (or the airline's declaration) linked,
  // not just any boarding pass in all documents
  const hasBoardingPass = useMemo(() => {
    return allLinkedDocuments.some(isFlightProof);
  }, [allLinkedDocuments]);
  const proofIsAirlineDeclaration = hasBoardingPass && !allLinkedDocuments.some(d => d.documentType === 'FLIGHT_BOARDING_PASS');
  const [isConverting, setIsConverting] = useState(false);
  const [conversionInfo, setConversionInfo] = useState<{ rate: number; month: number; year: number } | null>(null);

  // State for move-document dropdown
  const [movingDocId, setMovingDocId] = useState<string | null>(null);
  // State for replace-document inline upload
  const replaceFileInputRef = useRef<HTMLInputElement>(null);
  const [replacingDoc, setReplacingDoc] = useState(false);
  // Declarations linked to this specific travel item
  const itemDeclarations = useMemo(() =>
    declarationsOfTravel.filter(d => d.travelItemId === item.id),
    [declarationsOfTravel, item.id]
  );

  const queryClient = useQueryClient();

  // Mutation: move a document to a different travel item
  const moveDocumentMutation = useMutation({
    mutationFn: async ({ docId, targetItemId }: { docId: string; targetItemId: string }) => {
      // 1. Unlink from current item
      await participantApi.unlinkDocumentFromTravelItem(token, item.id, docId);
      // 2. Link to target item
      const targetItem = allTravelItems.find(t => t.id === targetItemId);
      if (targetItem && !targetItem.documentId) {
        // Target has no primary doc - set as primary
        await participantApi.updateTravelItem(token, targetItemId, { documentId: docId });
      } else {
        // Target already has a primary doc - add as additional
        const existingAdditional: string[] = [];
        if (targetItem?.additionalDocumentIds) {
          try { existingAdditional.push(...JSON.parse(targetItem.additionalDocumentIds)); } catch { /* ignore */ }
        }
        existingAdditional.push(docId);
        await participantApi.updateTravelItem(token, targetItemId, {
          additionalDocumentIds: JSON.stringify(existingAdditional),
        });
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['participant-auth'] });
      setMovingDocId(null);
      toast.success('Document moved');
    },
    onError: () => toast.error('Failed to move document'),
  });

  // Mutation: replace primary document
  const replaceDocumentMutation = useMutation({
    mutationFn: async (file: File) => {
      const result = await participantApi.uploadDocument(token, file);
      await participantApi.updateTravelItem(token, item.id, { documentId: result.document.id });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['participant-auth'] });
      setReplacingDoc(false);
      toast.success('Document replaced');
    },
    onError: (err) => { setReplacingDoc(false); toast.error(uploadErrorMessage(err, 'Failed to replace document'), { duration: 8000 }); },
  });

  // Mutation: move a declaration to a different travel item
  const moveDeclarationMutation = useMutation({
    mutationFn: ({ declarationId, targetItemId }: { declarationId: string; targetItemId: string }) =>
      participantApi.updateDeclarationOfTravel(token, declarationId, { travelItemId: targetItemId || null }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['participant-auth'] });
      toast.success('Declaration moved');
    },
    onError: () => toast.error('Failed to move declaration'),
  });

  // Local state for text inputs - prevents re-renders on every keystroke
  const [localFrom, setLocalFrom] = useState(item.fromLocation);
  const [localTo, setLocalTo] = useState(item.toLocation);
  const [localFlightNumber, setLocalFlightNumber] = useState(item.flightNumber || '');
  const [localBookingRef, setLocalBookingRef] = useState(item.bookingReference || '');
  const [localCompanyName, setLocalCompanyName] = useState(item.companyName || '');
  const [localAmount, setLocalAmount] = useState(String(item.amountOriginal || ''));
  const [localDistanceKm, setLocalDistanceKm] = useState(String(item.distanceKm || ''));

  // Sync local state when item changes from external source
  useEffect(() => {
    setLocalFrom(item.fromLocation);
    setLocalTo(item.toLocation);
    setLocalFlightNumber(item.flightNumber || '');
    setLocalBookingRef(item.bookingReference || '');
    setLocalCompanyName(item.companyName || '');
    setLocalAmount(String(item.amountOriginal || ''));
    setLocalDistanceKm(String(item.distanceKm || ''));
  }, [item.id]); // Only sync when switching to a different item

  // Helper to check if a value needs attention (unknown or empty)
  const needsAttention = (value: string) => {
    const v = value?.toLowerCase().trim() || '';
    return v === 'unknown' || v === '' || v === 'n/a' || v === '-';
  };

  // Check if amount needs attention (0 or very low, but NOT if it's part of a round-trip where amount is on the other leg)
  const amountNeedsAttention = (item.amountOriginal === 0 || item.amountOriginal === null) && !item.amountIncludedInRoundTrip;

  // Highlight style for fields that need attention
  const attentionInputClass = 'ring-2 ring-amber-400 bg-amber-50';

  // Auto-convert when currency, amount, or purchase date changes for non-EUR currencies
  const handleCurrencyConversion = useCallback(async () => {
    if (!isNonEurCurrency || !item.amountOriginal) return;

    // Purchase date is required for non-EUR
    if (!item.purchaseDate) return;

    setIsConverting(true);
    try {
      const result = await participantApi.convertCurrency(
        token,
        item.amountOriginal,
        item.currencyOriginal,
        item.purchaseDate
      );
      setConversionInfo({
        rate: result.rateToEur,
        month: result.month,
        year: result.year,
      });
      // Update the EUR amount
      if (result.eurAmount !== item.amountEur) {
        onUpdate({ amountEur: result.eurAmount });
      }
    } catch (error) {
      console.error('Currency conversion error:', error);
      toast.error('Failed to convert currency');
    }
    setIsConverting(false);
  }, [item.currencyOriginal, item.amountOriginal, item.purchaseDate, isNonEurCurrency, token, onUpdate, item.amountEur]);

  // Track previous conversion inputs to avoid re-converting on re-mount when data hasn't changed
  const lastConversionKey = useRef('');
  const conversionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Debounced conversion: only triggers after 5 seconds of inactivity or on blur
  const triggerConversionIfNeeded = useCallback(() => {
    if (!isNonEurCurrency || !item.purchaseDate || !item.amountOriginal) return;

    const conversionKey = `${item.currencyOriginal}|${item.amountOriginal}|${item.purchaseDate}`;
    if (conversionKey === lastConversionKey.current) return;

    // If we already have a EUR amount and this is just a re-mount (not a value change), skip
    if (lastConversionKey.current === '' && item.amountEur && item.amountEur > 0) {
      lastConversionKey.current = conversionKey;
      return;
    }

    lastConversionKey.current = conversionKey;
    handleCurrencyConversion();
  }, [isNonEurCurrency, item.purchaseDate, item.amountOriginal, item.currencyOriginal, item.amountEur, handleCurrencyConversion]);

  // Set up debounce timer when inputs change
  // Use shorter debounce (500ms) for purchase date changes (date picker completes in one action)
  // Use longer debounce (5s) for amount changes (user is typing)
  useEffect(() => {
    if (!isNonEurCurrency || !item.purchaseDate || !item.amountOriginal) return;

    const conversionKey = `${item.currencyOriginal}|${item.amountOriginal}|${item.purchaseDate}`;
    if (conversionKey === lastConversionKey.current) return;

    // Detect which field changed to determine debounce timing
    const prevParts = lastConversionKey.current.split('|');
    const purchaseDateChanged = prevParts.length === 3 && prevParts[2] !== String(item.purchaseDate);
    const currencyChanged = prevParts.length === 3 && prevParts[0] !== item.currencyOriginal;
    const debounceMs = (purchaseDateChanged || currencyChanged) ? 500 : 5000;

    // Clear previous timer
    if (conversionTimerRef.current) clearTimeout(conversionTimerRef.current);

    conversionTimerRef.current = setTimeout(() => {
      triggerConversionIfNeeded();
    }, debounceMs);

    return () => {
      if (conversionTimerRef.current) clearTimeout(conversionTimerRef.current);
    };
  }, [isNonEurCurrency, item.purchaseDate, item.amountOriginal, item.currencyOriginal, triggerConversionIfNeeded]);

  // Read-only card by default; the full edit form lives in a full-screen sheet.
  const [editOpen, setEditOpen] = useState(false);

  const modeLabel =
    item.modeOfTransport.charAt(0) + item.modeOfTransport.slice(1).toLowerCase();
  const displayEur =
    (item.currencyOriginal === 'EUR'
      ? (parseFloat(localAmount) || item.amountEur || 0)
      : (item.amountEur || 0)) + (item.luggageAmountEur || 0);

  return (
    <div className={clsx(
      'rounded-2xl relative overflow-hidden bg-white border shadow-sm',
      item.excludedFromReimbursement ? 'border-gray-200 opacity-60' : 'border-gray-100',
      item.checked && !item.excludedFromReimbursement && 'ring-2 ring-emerald-500 border-transparent'
    )}>
      <div className="p-4 sm:p-5">
        {/* Summary header */}
        <div className="flex items-start gap-3">
          <div className={clsx(
            'w-12 h-12 rounded-2xl border flex items-center justify-center flex-shrink-0',
            transportBgColors[item.modeOfTransport]
          )}>
            <Icon className={clsx('w-6 h-6', transportIconColors[item.modeOfTransport])} />
          </div>
          <div className="flex-1 min-w-0">
            <p className="font-bold text-gray-900 leading-snug">
              {item.fromLocation} → {item.toLocation}
            </p>
            <p className="text-sm text-gray-400 mt-0.5">
              {modeLabel} · {formatDate(item.departureDate)}
            </p>
          </div>
          <div className="text-right flex-shrink-0">
            {item.amountIncludedInRoundTrip ? (
              <p className="text-xs text-purple-600 italic mt-1">incl. in outbound</p>
            ) : (
              <>
                <p className="text-xl font-bold text-gray-900">{formatCurrency(displayEur)}</p>
                {item.currencyOriginal !== 'EUR' && (
                  <p className="text-xs text-gray-400">
                    {formatCurrency(parseFloat(localAmount) || item.amountOriginal, item.currencyOriginal)}
                  </p>
                )}
              </>
            )}
          </div>
        </div>

        {/* Chips */}
        {(item.excludedFromReimbursement || item.isRoundTrip || (item.luggageAmount != null && item.luggageAmount > 0) || (item.numberOfPassengers != null && item.numberOfPassengers > 1)) && (
          <div className="flex flex-wrap gap-1.5 mt-3">
            {item.excludedFromReimbursement && (
              <span className="px-2 py-0.5 bg-amber-100 text-amber-700 text-[11px] font-medium rounded-full flex items-center gap-1">
                <EyeOff className="w-3 h-3" />
                {item.exclusionReason === 'HOSTING_ORG_PAID'
                  ? 'Hosting org paid'
                  : item.exclusionReason === 'ORGANISATION'
                    ? 'Not reimbursed by your organisation'
                    : item.exclusionReason === 'GREEN_TRAVEL_EXTRA'
                      ? 'Counts with food and accommodation'
                      : 'Excluded'}
              </span>
            )}
            {item.isRoundTrip && (
              <span className="px-2 py-0.5 bg-purple-100 text-purple-700 text-[11px] font-medium rounded-full">Round-trip</span>
            )}
            {item.luggageAmount != null && item.luggageAmount > 0 && (
              <span className="px-2 py-0.5 bg-sky-100 text-sky-700 text-[11px] font-medium rounded-full">
                Luggage incl. ({formatCurrency(item.luggageAmountEur || item.luggageAmount)})
              </span>
            )}
            {item.numberOfPassengers != null && item.numberOfPassengers > 1 && (
              <span className="px-2 py-0.5 bg-blue-100 text-blue-700 text-[11px] font-medium rounded-full">{item.numberOfPassengers} passengers</span>
            )}
          </div>
        )}

        {/* Labeled detail rows */}
        <div className="mt-4 pt-4 border-t border-gray-100 grid grid-cols-2 gap-x-4 gap-y-3">
          <div className="col-span-2">
            <p className="text-[10px] font-semibold tracking-widest text-gray-400 uppercase">Carrier</p>
            <p className="text-sm font-medium text-gray-900 mt-0.5 truncate">{item.companyName || '—'}</p>
          </div>
          <div>
            <p className="text-[10px] font-semibold tracking-widest text-gray-400 uppercase">Reference</p>
            <p className="text-sm font-medium text-gray-900 mt-0.5 truncate">{item.bookingReference || '—'}</p>
          </div>
          <div>
            <p className="text-[10px] font-semibold tracking-widest text-gray-400 uppercase">Date</p>
            <p className="text-sm font-medium text-gray-900 mt-0.5">{formatDate(item.departureDate)}</p>
          </div>
          {isPlane && (
            <div className="col-span-2">
              <p className="text-[10px] font-semibold tracking-widest text-gray-400 uppercase">Flight no.</p>
              <p className="text-sm font-medium text-gray-900 mt-0.5">{item.flightNumber || '—'}</p>
            </div>
          )}
        </div>

        {/* Documents & declarations (compact) */}
        <div className="mt-3 space-y-1.5">
          {allLinkedDocuments.length > 0 ? (
            allLinkedDocuments.map((doc) => (
              <div key={doc.id} className="flex items-center gap-2 text-xs bg-gray-50 rounded-lg px-2.5 py-2">
                <FileText className="w-3.5 h-3.5 text-gray-400 flex-shrink-0" />
                <span className="text-gray-600 truncate flex-1">{doc.renamedFilename}</span>
                <button
                  onClick={() => onViewDocument(doc)}
                  className="text-primary-600 hover:text-primary-700 font-semibold flex-shrink-0"
                >
                  View
                </button>
              </div>
            ))
          ) : itemDeclarations.length === 0 ? (
            <div className="flex items-center gap-2 text-xs bg-amber-50 rounded-lg px-2.5 py-2">
              <AlertCircle className="w-3.5 h-3.5 text-amber-500 flex-shrink-0" />
              <span className="text-amber-700">No document linked — tap Edit to add one</span>
            </div>
          ) : null}
          {itemDeclarations.map((dec) => (
            <div key={dec.id} className="flex items-center gap-2 text-xs bg-emerald-50 rounded-lg px-2.5 py-2">
              <FileCheck className="w-3.5 h-3.5 text-emerald-500 flex-shrink-0" />
              <span className="text-emerald-700 truncate">Declaration of travel · {formatDate(dec.travelDate)}</span>
            </div>
          ))}
        </div>

        {/* Boarding pass missing (planes) */}
        {isPlane && !hasBoardingPass && !hasDeclaration && (
          <div className="mt-3 p-3 rounded-xl bg-amber-50 border border-amber-200">
            <div className="flex items-center gap-2">
              <Ticket className="w-4 h-4 text-amber-600 flex-shrink-0" />
              <span className="text-xs font-medium text-amber-700 flex-1">Boarding pass missing</span>
            </div>
            <div className="flex items-center gap-4 mt-1.5 pl-6">
              <button onClick={onUploadBoardingPass} className="text-xs text-amber-700 font-semibold underline">
                Upload now
              </button>
              <button onClick={onMissingBoardingPass} className="text-xs text-gray-500 hover:text-gray-700 underline">
                I don't have it
              </button>
            </div>
          </div>
        )}

        {/* Price missing (e.g. trip built from a boarding pass) */}
        {tripHasNoPrice(item) && (
          <div className="mt-3 p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-sm flex items-start gap-2">
            <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
            <span>
              <strong>Price missing.</strong> Boarding passes don't show a price — upload the booking confirmation or invoice and rebuild, or tap Edit and type the amount.
            </span>
          </div>
        )}

        {/* Verify hint while unconfirmed */}
        {!item.checked && !item.excludedFromReimbursement && (
          <div className="mt-3 p-3 rounded-xl bg-amber-50 text-amber-800 text-sm font-medium flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 flex-shrink-0" />
            Check the amount &amp; details match your document
          </div>
        )}

        {/* Actions */}
        <div className="mt-4 flex items-stretch gap-2">
          <button
            type="button"
            onClick={() => onToggleChecked()}
            className={clsx(
              'flex-1 rounded-2xl py-3 font-semibold text-sm transition-colors flex items-center justify-center gap-1.5',
              item.checked
                ? 'bg-emerald-100 text-emerald-700 hover:bg-emerald-200'
                : 'text-white bg-gradient-to-r from-primary-600 to-fuchsia-500 hover:opacity-95'
            )}
          >
            {item.checked ? (<><CheckCircle className="w-4 h-4" /> Confirmed</>) : 'Confirm trip ✓'}
          </button>
          <button
            type="button"
            onClick={() => setEditOpen(true)}
            className="px-5 rounded-2xl py-3 font-semibold text-sm bg-primary-50 text-primary-700 hover:bg-primary-100 transition-colors"
          >
            Edit
          </button>
        </div>
      </div>

      {/* Full-screen edit sheet — every field and document action lives here */}
      <Modal
        isOpen={editOpen}
        onClose={() => setEditOpen(false)}
        title={`Edit trip · ${item.fromLocation} → ${item.toLocation}`}
        size="lg"
      >
      <div>
      {/* Boarding Pass / Declaration Status Bar for Flights */}
      {isPlane && (
        <div className={clsx(
          'mb-4 p-3 rounded-xl flex items-center justify-between',
          (hasBoardingPass || hasDeclaration) ? 'bg-emerald-50 border border-emerald-200' : 'bg-amber-50 border border-amber-200'
        )}>
          <div className="flex items-center gap-2">
            {hasBoardingPass ? (
              <>
                <Ticket className="w-5 h-5 text-emerald-600" />
                <span className="text-sm font-medium text-emerald-700">
                  {proofIsAirlineDeclaration ? 'Airline Declaration Added' : 'Boarding Pass Added'}
                </span>
              </>
            ) : hasDeclaration ? (
              <>
                <FileCheck className="w-5 h-5 text-emerald-600" />
                <span className="text-sm font-medium text-emerald-700">
                  Declaration Created
                </span>
              </>
            ) : (
              <>
                <Ticket className="w-5 h-5 text-amber-600" />
                <span className="text-sm font-medium text-amber-700">
                  Boarding Pass Missing
                </span>
              </>
            )}
          </div>
          {!hasBoardingPass && !hasDeclaration && (
            <div className="flex items-center gap-3">
              <button
                onClick={onUploadBoardingPass}
                className="text-sm text-amber-700 hover:text-amber-800 font-medium underline"
              >
                Upload now
              </button>
              <button
                onClick={onMissingBoardingPass}
                className="text-sm text-gray-500 hover:text-gray-700 flex items-center gap-1"
                title="Can't find your boarding pass?"
              >
                <Info className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Missing?</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Multi-passenger booking alert */}
      {item.numberOfPassengers && item.numberOfPassengers > 1 && (
        <div className="mb-4 p-3 rounded-xl bg-blue-50 border border-blue-200">
          <div className="flex items-center gap-3">
            <Users className="w-5 h-5 text-blue-600 flex-shrink-0" />
            <div>
              <p className="text-sm font-medium text-blue-800">
                Multi-person booking ({item.numberOfPassengers} passengers)
              </p>
              <p className="text-xs text-blue-700 mt-1">
                The full booking amount is claimed for reimbursement.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Round-trip indicator */}
      {item.isRoundTrip && (
        <div className="mb-4 p-2 rounded-lg bg-purple-50 border border-purple-200 flex items-center gap-2">
          <span className="text-xs font-medium text-purple-700">
            Round-trip booking
          </span>
          <span className="text-xs text-purple-600">
            (Requires 2 boarding passes: outbound and return)
          </span>
        </div>
      )}

      {/* Luggage fee indicator */}
      {item.luggageAmount != null && item.luggageAmount > 0 && (
        <div className="mb-4 p-2 rounded-lg bg-sky-50 border border-sky-200 flex items-center gap-2">
          <span className="text-xs font-medium text-sky-700">
            Luggage fee included
          </span>
          <span className="text-xs text-sky-600">
            ({formatCurrency(item.luggageAmountEur || item.luggageAmount)} added from separate luggage invoice)
          </span>
        </div>
      )}

      {/* Linked Documents */}
      {/* Hidden file input for replace */}
      <input
        ref={replaceFileInputRef}
        type="file"
        accept={acceptWithIphonePhotos('.pdf,.jpg,.jpeg,.png,.webp')}
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            setReplacingDoc(true);
            replaceDocumentMutation.mutate(file);
          }
          e.target.value = '';
        }}
      />
      {allLinkedDocuments.length > 0 ? (
        <div className="mb-4 space-y-2">
          {allLinkedDocuments.map((doc, index) => (
            <div key={doc.id} className="space-y-1">
              <div className="p-3 bg-white rounded-lg border border-gray-200 flex items-center gap-3">
                <FileText className="w-4 h-4 text-gray-400 flex-shrink-0" />
                <div className="flex-1 min-w-0">
                  <span className="text-sm text-gray-600 truncate block">{doc.renamedFilename}</span>
                  {index > 0 && (
                    <span className="text-xs text-gray-400">Additional document</span>
                  )}
                </div>
                <button onClick={() => onViewDocument(doc)} className="text-xs text-primary-600 hover:text-primary-700 font-medium flex-shrink-0">
                  View
                </button>
                {index === 0 && (
                  <button
                    onClick={() => replaceFileInputRef.current?.click()}
                    disabled={replacingDoc}
                    className="text-xs text-blue-500 hover:text-blue-600 font-medium flex-shrink-0"
                    title="Replace with a new file"
                  >
                    {replacingDoc ? 'Replacing…' : 'Replace'}
                  </button>
                )}
                <button onClick={() => onUnlinkDocument(doc.id)} className="text-xs text-red-500 hover:text-red-600 font-medium flex-shrink-0">
                  Unlink
                </button>
                <button
                  onClick={() => setMovingDocId(movingDocId === doc.id ? null : doc.id)}
                  className="text-xs text-gray-500 hover:text-gray-700 font-medium flex items-center gap-1 flex-shrink-0"
                  title="Move to a different travel item"
                >
                  <ArrowRight className="w-3 h-3" />
                  Move
                </button>
              </div>
              {/* Inline move-to dropdown */}
              {movingDocId === doc.id && (
                <div className="pl-3">
                  <select
                    className="text-xs border border-gray-200 rounded px-2 py-1 w-full"
                    defaultValue=""
                    onChange={(e) => {
                      if (e.target.value) {
                        moveDocumentMutation.mutate({ docId: doc.id, targetItemId: e.target.value });
                      }
                    }}
                  >
                    <option value="" disabled>Move to travel item…</option>
                    {allTravelItems.filter(t => t.id !== item.id).map(t => (
                      <option key={t.id} value={t.id}>
                        {t.fromLocation} → {t.toLocation} ({new Date(t.departureDate).toLocaleDateString()})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          ))}
        </div>
      ) : (
        <div className="mb-4">
          <InlineDocumentUpload token={token} onUpdate={onUpdate} />
        </div>
      )}

      {/* Linked Declarations of Travel */}
      {itemDeclarations.length > 0 && (
        <div className="mb-4 space-y-2">
          {itemDeclarations.map((dec) => (
            <div key={dec.id} className="space-y-1">
              <div className="p-3 bg-emerald-50 rounded-lg border border-emerald-200 flex items-center gap-3">
                <FileCheck className="w-4 h-4 text-emerald-500 flex-shrink-0" />
                <div className="flex-1 min-w-0">
                  <span className="text-sm text-emerald-800 truncate block">
                    Declaration of Travel — {dec.fromPlace} → {dec.toPlace}
                  </span>
                  <span className="text-xs text-emerald-600">{formatDate(dec.travelDate)}</span>
                </div>
                <button
                  onClick={() => setMovingDocId(movingDocId === `dec-${dec.id}` ? null : `dec-${dec.id}`)}
                  className="text-xs text-gray-500 hover:text-gray-700 font-medium flex items-center gap-1 flex-shrink-0"
                  title="Move to a different travel item"
                >
                  <ArrowRight className="w-3 h-3" />
                  Move
                </button>
              </div>
              {movingDocId === `dec-${dec.id}` && (
                <div className="pl-3">
                  <select
                    className="text-xs border border-gray-200 rounded px-2 py-1 w-full"
                    defaultValue=""
                    onChange={(e) => {
                      if (e.target.value) {
                        moveDeclarationMutation.mutate({ declarationId: dec.id, targetItemId: e.target.value });
                        setMovingDocId(null);
                      }
                    }}
                  >
                    <option value="" disabled>Move to travel item…</option>
                    {allTravelItems.filter(t => t.id !== item.id).map(t => (
                      <option key={t.id} value={t.id}>
                        {t.fromLocation} → {t.toLocation} ({new Date(t.departureDate).toLocaleDateString()})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Editable Fields */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <Select
          label="Mode of Transport"
          value={item.modeOfTransport}
          options={transportOptions}
          onChange={(e) => onUpdate({ modeOfTransport: e.target.value as TransportMode })}
        />
        <Input
          label={<span className="flex items-center gap-1">From {needsAttention(localFrom) && <span className="text-amber-500 text-xs">(needs input)</span>}</span>}
          value={localFrom}
          onChange={(e) => setLocalFrom(e.target.value)}
          onBlur={() => localFrom !== item.fromLocation && onUpdate({ fromLocation: localFrom })}
          className={needsAttention(localFrom) ? attentionInputClass : ''}
        />
        <Input
          label={<span className="flex items-center gap-1">To {needsAttention(localTo) && <span className="text-amber-500 text-xs">(needs input)</span>}</span>}
          value={localTo}
          onChange={(e) => setLocalTo(e.target.value)}
          onBlur={() => localTo !== item.toLocation && onUpdate({ toLocation: localTo })}
          className={needsAttention(localTo) ? attentionInputClass : ''}
        />
        <Input
          label="Departure Date"
          type="date"
          value={item.departureDate.split('T')[0]}
          onChange={(e) => onUpdate({ departureDate: e.target.value })}
        />
        {item.amountIncludedInRoundTrip ? null : (
          <>
            <Input
              label={<span className="flex items-center gap-1">Amount {amountNeedsAttention && <span className="text-amber-500 text-xs">(needs input)</span>}</span>}
              type="number"
              step="0.01"
              value={localAmount}
              onChange={(e) => setLocalAmount(e.target.value)}
              onBlur={() => {
                const parsed = parseFloat(localAmount);
                if (!isNaN(parsed) && parsed !== item.amountOriginal) {
                  onUpdate({ amountOriginal: parsed });
                }
                // Trigger currency conversion on blur
                setTimeout(() => triggerConversionIfNeeded(), 100);
              }}
              className={amountNeedsAttention ? attentionInputClass : ''}
            />
            <Select
              label="Currency"
              value={item.currencyOriginal}
              options={currencyOptions}
              onChange={(e) => onUpdate({ currencyOriginal: e.target.value })}
            />
            {/* Purchase Date - required for non-EUR currencies */}
            {isNonEurCurrency && (
              <div className="col-span-1">
                <Input
                  label={
                    <span className="flex items-center gap-1">
                      Purchase Date
                      <span className="text-red-500">*</span>
                      <span className="text-xs text-gray-400 ml-1">(for exchange rate)</span>
                    </span>
                  }
                  type="date"
                  value={item.purchaseDate?.split('T')[0] || ''}
                  min={`${new Date().getFullYear() - 3}-01-01`}
                  max={new Date().toISOString().split('T')[0]}
                  onChange={(e) => onUpdate({ purchaseDate: e.target.value })}
                  onBlur={() => triggerConversionIfNeeded()}
                  required
                />
                {conversionInfo && !isConverting && (
                  <p className="text-xs text-gray-500 mt-1">
                    Rate ({conversionInfo.month}/{conversionInfo.year}): 1 {item.currencyOriginal} = {conversionInfo.rate.toFixed(4)} EUR
                  </p>
                )}
                {isConverting && (
                  <p className="text-xs text-blue-500 mt-1 flex items-center gap-1">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    Converting...
                  </p>
                )}
                {isNonEurCurrency && !item.purchaseDate && (
                  <p className="text-xs text-amber-600 mt-1">
                    Purchase date is required for currency conversion
                  </p>
                )}
              </div>
            )}
          </>
        )}
        {isPlane && (
          <>
            <Input
              label={<span className="flex items-center gap-1">Flight Number {needsAttention(localFlightNumber) && <span className="text-amber-500 text-xs">(needs input)</span>}</span>}
              value={localFlightNumber}
              onChange={(e) => setLocalFlightNumber(e.target.value)}
              onBlur={() => localFlightNumber !== (item.flightNumber || '') && onUpdate({ flightNumber: localFlightNumber })}
              className={needsAttention(localFlightNumber) ? attentionInputClass : ''}
            />
            <Input
              label="Booking Reference"
              value={localBookingRef}
              onChange={(e) => setLocalBookingRef(e.target.value)}
              onBlur={() => localBookingRef !== (item.bookingReference || '') && onUpdate({ bookingReference: localBookingRef })}
            />
          </>
        )}
        <Input
          label="Company / Airline"
          value={localCompanyName}
          onChange={(e) => setLocalCompanyName(e.target.value)}
          onBlur={() => localCompanyName !== (item.companyName || '') && onUpdate({ companyName: localCompanyName })}
          placeholder="e.g., Ryanair, Deutsche Bahn"
        />
        {/* Car travel specific fields */}
        {item.modeOfTransport === 'CAR' && (
          <>
            <div className="col-span-1">
              <Input
                label={
                  <span className="flex items-center gap-1">
                    Distance (km)
                    <span className="text-xs text-gray-400 ml-1">(one-way)</span>
                  </span>
                }
                type="number"
                step="1"
                min="0"
                value={localDistanceKm}
                onChange={(e) => setLocalDistanceKm(e.target.value)}
                onBlur={() => {
                  const parsed = parseFloat(localDistanceKm);
                  if (!isNaN(parsed) && parsed !== item.distanceKm) {
                    onUpdate({ distanceKm: parsed });
                  }
                }}
                placeholder="e.g., 350"
              />
              <p className="text-xs text-gray-500 mt-1">
                Enter the distance driven. Reimbursement = distance × rate per km.
              </p>
            </div>
            <div className="col-span-1">
              <label className="flex items-center gap-2 p-3 bg-white rounded-lg border border-gray-200 cursor-pointer hover:bg-gray-50">
                <input
                  type="checkbox"
                  checked={item.isDriverCarpool || false}
                  onChange={(e) => onUpdate({ isDriverCarpool: e.target.checked })}
                  className="rounded border-gray-300 text-primary-600 focus:ring-primary-500"
                />
                <div>
                  <span className="text-sm font-medium text-gray-700">I was the driver</span>
                  <p className="text-xs text-gray-500">Check if you drove (not a passenger)</p>
                </div>
              </label>
            </div>
          </>
        )}
      </div>

      {/* Exclude from reimbursement toggle (the organisation's own decision can only be undone by the organisation) */}
      {item.exclusionReason === 'ORGANISATION' ? (
        <div className="mt-4 pt-4 border-t border-gray-200">
          <p className="flex items-start gap-2 text-sm text-gray-600 p-3 bg-gray-50 rounded-xl">
            <EyeOff className="w-4 h-4 flex-shrink-0 mt-0.5" />
            Your organisation decided not to reimburse this trip. Please contact them if you think this is wrong.
          </p>
        </div>
      ) : item.excludedFromReimbursement && item.exclusionReason === 'GREEN_TRAVEL_EXTRA' ? (
        <div className="mt-4 pt-4 border-t border-gray-200">
          <p className="flex items-start gap-2 text-sm text-gray-600 p-3 bg-gray-50 rounded-xl" data-receipt-trip-note>
            <EyeOff className="w-4 h-4 flex-shrink-0 mt-0.5" />
            This is a meal or hotel receipt. It counts with your food and accommodation receipts, so it is not added to your travel costs as well. You don't need to do anything.
          </p>
        </div>
      ) : (
      <div className="mt-4 pt-4 border-t border-gray-200">
        <button
          type="button"
          onClick={() =>
            onUpdate(
              item.excludedFromReimbursement
                ? { excludedFromReimbursement: false, exclusionReason: null }
                : { excludedFromReimbursement: true }
            )
          }
          className={clsx(
            'flex items-center gap-2 text-sm px-3 py-1.5 rounded-lg transition-colors',
            item.excludedFromReimbursement
              ? 'text-emerald-700 bg-emerald-50 hover:bg-emerald-100'
              : 'text-gray-500 hover:text-gray-700 hover:bg-gray-100'
          )}
        >
          {item.excludedFromReimbursement ? (
            <>
              <Eye className="w-4 h-4" />
              Re-include in reimbursement
            </>
          ) : (
            <>
              <EyeOff className="w-4 h-4" />
              Exclude from reimbursement
            </>
          )}
        </button>

        {/* Why is it excluded? Helps the organisation understand the claim */}
        {item.excludedFromReimbursement && (
          <div className="mt-3 ml-1 space-y-2 p-3 bg-gray-50 rounded-xl">
            <p className="text-xs font-medium text-gray-500">Why is this trip not claimed?</p>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="radio"
                name={`exclusion-reason-${item.id}`}
                checked={item.exclusionReason === 'HOSTING_ORG_PAID'}
                onChange={() => onUpdate({ exclusionReason: 'HOSTING_ORG_PAID' })}
                className="text-primary-600 focus:ring-primary-500"
              />
              <span className="text-sm text-gray-700">The hosting organisation paid this trip</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="radio"
                name={`exclusion-reason-${item.id}`}
                checked={item.exclusionReason === 'OTHER' || !item.exclusionReason}
                onChange={() => onUpdate({ exclusionReason: 'OTHER' })}
                className="text-primary-600 focus:ring-primary-500"
              />
              <span className="text-sm text-gray-700">Other reason (e.g. personal trip)</span>
            </label>
          </div>
        )}
      </div>
      )}

      {/* Sheet actions: delete or done */}
      <div className="mt-6 pt-4 border-t border-gray-200 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => { setEditOpen(false); onDelete(); }}
          className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium text-red-500 hover:bg-red-50 transition-colors"
        >
          <Trash2 className="w-4 h-4" />
          Delete this trip
        </button>
        <Button onClick={() => setEditOpen(false)}>
          Done
        </Button>
      </div>
      </div>
      </Modal>
    </div>
  );
}

// Add Travel Modal
function AddTravelModal({
  isOpen,
  onClose,
  token,
  documents,
  travelItems,
  onViewDocument,
  carRatePerKm = 0.22,
}: {
  isOpen: boolean;
  onClose: () => void;
  token: string;
  documents: Document[];
  travelItems: TravelItem[];
  onViewDocument: (doc: Document) => void;
  carRatePerKm?: number;
}) {
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<'create' | 'link'>('create');
  const [formData, setFormData] = useState({
    modeOfTransport: 'PLANE' as TransportMode,
    fromLocation: '',
    toLocation: '',
    departureDate: '',
    amountOriginal: 0,
    currencyOriginal: 'EUR',
    flightNumber: '',
    bookingReference: '',
    companyName: '',
  });
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [selectedExistingDocId, setSelectedExistingDocId] = useState<string>('');
  const [selectedTravelItemId, setSelectedTravelItemId] = useState<string>('');

  // Car travel specific state
  const [distanceKm, setDistanceKm] = useState<number>(0);
  const [isCarpooling, setIsCarpooling] = useState(false);
  const [carpoolRole, setCarpoolRole] = useState<'driver' | 'passenger'>('driver');

  // Calculate car travel amount
  const carAmount = isCarpooling && carpoolRole === 'passenger' ? 0 : distanceKm * carRatePerKm;

  // Find documents that are not linked to any travel item
  // Exclude FLIGHT_BOARDING_PASS since they're associated with flights by type, not direct link
  // Include both primary documentId and additionalDocumentIds in the linked set
  const linkedDocIds = useMemo(() => {
    const ids = new Set<string>();
    travelItems.forEach(t => {
      if (t.documentId) ids.add(t.documentId);
      if (t.additionalDocumentIds) {
        try {
          const additionalIds = JSON.parse(t.additionalDocumentIds) as string[];
          additionalIds.forEach(id => ids.add(id));
        } catch {
          // Ignore invalid JSON
        }
      }
    });
    return ids;
  }, [travelItems]);
  const unlinkedDocs = documents.filter(d =>
    !linkedDocIds.has(d.id) && !isNonTripDocument(d)
  );

  const uploadAndCreateMutation = useMutation({
    mutationFn: async () => {
      let documentId: string | undefined;

      // Use existing document if selected
      if (selectedExistingDocId) {
        documentId = selectedExistingDocId;
      } else if (selectedFile) {
        // Upload new document if file selected
        const uploadResult = await participantApi.uploadDocument(token, selectedFile);
        documentId = uploadResult.document.id;
      }

      // Prepare travel item data
      const travelItemData = {
        ...formData,
        // The server works out the euros (an amount in another currency is converted there).
        // A car trip is kilometres × the rate, which is always euros.
        amountOriginal: formData.modeOfTransport === 'CAR' ? carAmount : formData.amountOriginal,
        currencyOriginal: formData.modeOfTransport === 'CAR' ? 'EUR' : formData.currencyOriginal,
        documentId,
        // Car travel specific fields
        distanceKm: formData.modeOfTransport === 'CAR' ? distanceKm : undefined,
        isDriverCarpool: formData.modeOfTransport === 'CAR' && isCarpooling ? carpoolRole === 'driver' : undefined,
      };

      return participantApi.createTravelItem(token, travelItemData);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['participant-auth'] });
      toast.success('Travel item added');
      onClose();
      // Reset form
      setFormData({
        modeOfTransport: 'PLANE',
        fromLocation: '',
        toLocation: '',
        departureDate: '',
        amountOriginal: 0,
        currencyOriginal: 'EUR',
        flightNumber: '',
        bookingReference: '',
        companyName: '',
      });
      setSelectedFile(null);
      setSelectedExistingDocId('');
      // Reset car-specific state
      setDistanceKm(0);
      setIsCarpooling(false);
      setCarpoolRole('driver');
    },
    onError: (err) => {
      toast.error(uploadErrorMessage(err, 'Failed to add travel item'), { duration: 8000 });
    },
  });

  // Mutation to link a document to an existing travel item
  const linkDocumentMutation = useMutation({
    mutationFn: async () => {
      if (!selectedExistingDocId || !selectedTravelItemId) {
        throw new Error('Please select both a document and a travel item');
      }

      const targetItem = travelItems.find(t => t.id === selectedTravelItemId);
      if (!targetItem) throw new Error('Travel item not found');

      // Get existing additional document IDs
      let additionalIds: string[] = [];
      if (targetItem.additionalDocumentIds) {
        try {
          additionalIds = JSON.parse(targetItem.additionalDocumentIds) as string[];
        } catch {
          additionalIds = [];
        }
      }

      // Add new document ID (avoid duplicates)
      if (!additionalIds.includes(selectedExistingDocId) && targetItem.documentId !== selectedExistingDocId) {
        additionalIds.push(selectedExistingDocId);
      }

      // Update the travel item with new additional documents
      return participantApi.updateTravelItem(token, selectedTravelItemId, {
        additionalDocumentIds: additionalIds.length > 0 ? JSON.stringify(additionalIds) : null,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['participant-auth'] });
      toast.success('Document linked to travel item');
      onClose();
      setSelectedExistingDocId('');
      setSelectedTravelItemId('');
      setMode('create');
    },
    onError: (error) => {
      toast.error(error instanceof Error ? error.message : 'Failed to link document');
    },
  });

  // Mutation to delete an unlinked document
  const deleteUnlinkedDocMutation = useMutation({
    mutationFn: (docId: string) => participantApi.deleteDocument(token, docId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['participant-auth'] });
      toast.success('Document deleted');
    },
    onError: () => {
      toast.error('Failed to delete document');
    },
  });

  const handleDeleteUnlinkedDoc = (e: React.MouseEvent, docId: string, docName: string) => {
    e.stopPropagation();
    if (window.confirm(`Delete document "${docName}"? This cannot be undone.`)) {
      if (selectedExistingDocId === docId) setSelectedExistingDocId('');
      deleteUnlinkedDocMutation.mutate(docId);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'link') {
      linkDocumentMutation.mutate();
    } else {
      uploadAndCreateMutation.mutate();
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={unlinkedDocs.length > 0 ? "Manage Documents" : "Add Travel Manually"} size="lg">
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Mode tabs - only show if there are unlinked documents */}
        {unlinkedDocs.length > 0 && (
          <div className="flex border-b border-gray-200">
            <button
              type="button"
              onClick={() => setMode('create')}
              className={clsx(
                'px-4 py-2 text-sm font-medium border-b-2 -mb-px transition-colors',
                mode === 'create'
                  ? 'border-emerald-500 text-emerald-600'
                  : 'border-transparent text-gray-500 hover:text-gray-700'
              )}
            >
              Create New Travel Item
            </button>
            <button
              type="button"
              onClick={() => setMode('link')}
              className={clsx(
                'px-4 py-2 text-sm font-medium border-b-2 -mb-px transition-colors',
                mode === 'link'
                  ? 'border-emerald-500 text-emerald-600'
                  : 'border-transparent text-gray-500 hover:text-gray-700'
              )}
            >
              Link to Existing Travel Item
            </button>
          </div>
        )}

        {mode === 'link' ? (
          /* Link mode - connect document to existing travel item */
          <div className="space-y-4">
            <div className="p-4 bg-blue-50 rounded-xl">
              <p className="text-sm text-blue-800">
                Select a document and an existing travel item to link them together.
              </p>
            </div>

            {/* Document selection */}
            <div>
              <label className="label">Select Document</label>
              <p className="text-xs text-gray-500 mb-2">Click a document below to link it to this travel item</p>
              <div className="space-y-2 max-h-48 overflow-y-auto">
                {unlinkedDocs.map(doc => (
                  <div
                    key={doc.id}
                    className={clsx(
                      'flex items-center justify-between p-3 rounded-xl border-2 cursor-pointer transition-all',
                      selectedExistingDocId === doc.id
                        ? 'border-emerald-500 bg-emerald-50 shadow-sm'
                        : 'border-gray-200 hover:border-primary-300 hover:bg-gray-50 hover:shadow-sm'
                    )}
                    onClick={() => setSelectedExistingDocId(selectedExistingDocId === doc.id ? '' : doc.id)}
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div className={clsx(
                        'w-5 h-5 rounded-full border-2 flex items-center justify-center flex-shrink-0',
                        selectedExistingDocId === doc.id
                          ? 'border-emerald-500 bg-emerald-500'
                          : 'border-gray-300'
                      )}>
                        {selectedExistingDocId === doc.id && (
                          <div className="w-2 h-2 rounded-full bg-white" />
                        )}
                      </div>
                      <FileText className="w-4 h-4 text-gray-400 flex-shrink-0" />
                      <span className="text-sm text-gray-700 truncate">{doc.originalFilename}</span>
                    </div>
                    <div className="flex items-center gap-1 ml-2">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onViewDocument(doc);
                        }}
                        className="text-sm text-blue-600 hover:text-blue-700 font-medium"
                      >
                        View
                      </button>
                      <button
                        type="button"
                        onClick={(e) => handleDeleteUnlinkedDoc(e, doc.id, doc.originalFilename)}
                        className="p-1 text-red-400 hover:text-red-600 transition-colors"
                        title="Delete document"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Travel item selection */}
            <div>
              <label className="label">Select Travel Item to Link</label>
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {travelItems.map(item => (
                  <div
                    key={item.id}
                    className={clsx(
                      'flex items-center justify-between p-3 rounded-lg border cursor-pointer transition-colors',
                      selectedTravelItemId === item.id
                        ? 'border-emerald-500 bg-emerald-50'
                        : 'border-gray-200 hover:border-gray-300 hover:bg-gray-50'
                    )}
                    onClick={() => setSelectedTravelItemId(selectedTravelItemId === item.id ? '' : item.id)}
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      {React.createElement(transportIcons[item.modeOfTransport] || HelpCircle, {
                        className: 'w-5 h-5 text-gray-500 flex-shrink-0',
                      })}
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-gray-900 truncate">
                          {item.fromLocation} → {item.toLocation}
                        </div>
                        <div className="text-xs text-gray-500">
                          {formatDate(item.departureDate)}
                          {item.flightNumber && ` • ${item.flightNumber}`}
                        </div>
                      </div>
                    </div>
                    {selectedTravelItemId === item.id && (
                      <CheckCircle className="w-4 h-4 text-emerald-500 flex-shrink-0" />
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-3 pt-4 border-t border-gray-100">
              <Button type="button" variant="secondary" onClick={onClose}>
                Cancel
              </Button>
              <Button
                type="submit"
                loading={linkDocumentMutation.isPending}
                disabled={!selectedExistingDocId || !selectedTravelItemId}
              >
                Link Document
              </Button>
            </div>
          </div>
        ) : (
          /* Create mode - existing functionality */
          <>
            <div className="p-4 bg-blue-50 rounded-xl">
              <p className="text-sm text-blue-800">
                Please upload a supporting document (ticket, invoice, receipt) for this travel item.
                If you don't have a document, you'll need to provide a declaration later.
              </p>
            </div>

            {/* Document Selection - Existing or New Upload */}
            <div>
              <label className="label">Supporting Document</label>

              {/* Option to link existing unlinked document */}
              {unlinkedDocs.length > 0 && (
                <div className="mb-3">
                  <p className="text-sm text-amber-700 mb-2 flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4" />
                    You have {unlinkedDocs.length} uploaded document(s) not linked to any travel item
                  </p>
                  <div className="space-y-2 max-h-48 overflow-y-auto">
                    {unlinkedDocs.map(doc => (
                      <div
                        key={doc.id}
                        className={clsx(
                          'flex items-center justify-between p-3 rounded-lg border cursor-pointer transition-colors',
                          selectedExistingDocId === doc.id
                            ? 'border-emerald-500 bg-emerald-50'
                            : 'border-gray-200 hover:border-gray-300 hover:bg-gray-50'
                        )}
                        onClick={() => {
                          setSelectedExistingDocId(selectedExistingDocId === doc.id ? '' : doc.id);
                          if (selectedExistingDocId !== doc.id) setSelectedFile(null);
                        }}
                      >
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <FileText className="w-4 h-4 text-gray-400 flex-shrink-0" />
                          <span className="text-sm text-gray-700 truncate">{doc.originalFilename}</span>
                          {selectedExistingDocId === doc.id && (
                            <CheckCircle className="w-4 h-4 text-emerald-500 flex-shrink-0" />
                          )}
                        </div>
                        <div className="flex items-center gap-1 ml-2">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onViewDocument(doc);
                            }}
                            className="text-sm text-blue-600 hover:text-blue-700 font-medium"
                          >
                            View
                          </button>
                          <button
                            type="button"
                            onClick={(e) => handleDeleteUnlinkedDoc(e, doc.id, doc.originalFilename)}
                            className="p-1 text-red-400 hover:text-red-600 transition-colors"
                            title="Delete document"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Or upload new file */}
          {!selectedExistingDocId && (
            <div className="border-2 border-dashed border-gray-200 rounded-xl p-4">
              {selectedFile ? (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setSelectedFile(null)}
                    className="absolute top-2 right-2 p-1 bg-white rounded-full shadow hover:bg-red-50 z-10"
                  >
                    <X className="w-3 h-3 text-gray-500" />
                  </button>
                  {selectedFile.type.startsWith('image/') ? (
                    <img
                      src={URL.createObjectURL(selectedFile)}
                      alt="Preview"
                      className="max-h-40 rounded-lg mx-auto cursor-pointer"
                      onClick={() => window.open(URL.createObjectURL(selectedFile), '_blank')}
                    />
                  ) : (
                    <div className="flex items-center gap-3 cursor-pointer" onClick={() => window.open(URL.createObjectURL(selectedFile), '_blank')}>
                      <FileText className="w-8 h-8 text-red-400" />
                      <div>
                        <p className="text-sm font-medium text-gray-700">{selectedFile.name}</p>
                        <p className="text-xs text-gray-500">{(selectedFile.size / 1024).toFixed(0)} KB — click to preview</p>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <label className="cursor-pointer flex flex-col items-center">
                  <Upload className="w-8 h-8 text-gray-400 mb-2" />
                  <span className="text-sm text-gray-600">
                    {unlinkedDocs.length > 0 ? 'Or upload a new document' : 'Click to upload document'}
                  </span>
                  <input
                    type="file"
                    className="hidden"
                    accept={acceptWithIphonePhotos('.pdf,.jpg,.jpeg,.png,.webp')}
                    onChange={async (e) => {
                      const file = e.target.files?.[0] || null;
                      e.target.value = '';
                      if (!file) return;
                      // An iPhone photo (HEIC) becomes a JPEG here already, so the preview below works
                      const converting = (await isIphonePhoto(file)) ? toast.loading('Converting the iPhone photo…') : null;
                      try {
                        setSelectedFile(await toUploadableFile(file));
                      } catch (err) {
                        toast.error(uploadErrorMessage(err, 'This file could not be used'), { duration: 8000 });
                      } finally {
                        if (converting) toast.dismiss(converting);
                      }
                    }}
                  />
                </label>
              )}
            </div>
          )}

              {selectedExistingDocId && (
                <button
                  type="button"
                  onClick={() => setSelectedExistingDocId('')}
                  className="text-sm text-blue-600 hover:text-blue-700 mt-2"
                >
                  Clear selection and upload new instead
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-4">
              <Select
                label="Mode of Transport"
                value={formData.modeOfTransport}
                options={transportOptions}
                onChange={(e) => setFormData({ ...formData, modeOfTransport: e.target.value as TransportMode })}
              />
              <Input
                label="Departure Date"
                type="date"
                value={formData.departureDate}
                onChange={(e) => setFormData({ ...formData, departureDate: e.target.value })}
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <Input
                label="From"
                value={formData.fromLocation}
                onChange={(e) => setFormData({ ...formData, fromLocation: e.target.value })}
                placeholder="e.g., Amsterdam"
                required
              />
              <Input
                label="To"
                value={formData.toLocation}
                onChange={(e) => setFormData({ ...formData, toLocation: e.target.value })}
                placeholder="e.g., Barcelona"
                required
              />
            </div>

            <Input
              label="Company / Airline / Operator Name"
              value={formData.companyName}
              onChange={(e) => setFormData({ ...formData, companyName: e.target.value })}
              placeholder="e.g., KLM, Flixbus, SNCF"
            />

            {/* Amount section - different for CAR mode */}
            {formData.modeOfTransport === 'CAR' ? (
              <>
                {/* Kilometer input for car */}
                <div>
                  <Input
                    label="Distance (km)"
                    type="number"
                    step="1"
                    min="0"
                    value={distanceKm || ''}
                    onChange={(e) => setDistanceKm(parseFloat(e.target.value) || 0)}
                    placeholder="Enter distance in kilometers"
                    required
                  />
                  <p className="text-xs text-gray-500 mt-1">
                    Rate: €{carRatePerKm.toFixed(2)}/km = <strong>€{carAmount.toFixed(2)}</strong>
                  </p>
                </div>

                {/* Carpool option */}
                <div className="space-y-3">
                  <label className="flex items-center gap-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isCarpooling}
                      onChange={(e) => setIsCarpooling(e.target.checked)}
                      className="rounded border-gray-300 text-emerald-600 focus:ring-emerald-500"
                    />
                    <span className="text-sm text-gray-700">I carpooled with another participant</span>
                  </label>

                  {isCarpooling && (
                    <div className="ml-6 space-y-2 p-3 bg-gray-50 rounded-lg">
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="radio"
                          name="carpoolRole"
                          checked={carpoolRole === 'driver'}
                          onChange={() => setCarpoolRole('driver')}
                          className="text-emerald-600 focus:ring-emerald-500"
                        />
                        <span className="text-sm text-gray-700">I was the driver (full reimbursement: €{(distanceKm * carRatePerKm).toFixed(2)})</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="radio"
                          name="carpoolRole"
                          checked={carpoolRole === 'passenger'}
                          onChange={() => setCarpoolRole('passenger')}
                          className="text-emerald-600 focus:ring-emerald-500"
                        />
                        <span className="text-sm text-gray-700">I was a passenger (no reimbursement)</span>
                      </label>
                      {carpoolRole === 'passenger' && (
                        <p className="text-xs text-amber-600 mt-1">
                          As a passenger, your reimbursement will be €0 (you had no travel costs).
                        </p>
                      )}
                    </div>
                  )}
                </div>

                {/* Info about supporting documents */}
                <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg">
                  <p className="text-sm text-blue-800">
                    <strong>Optional:</strong> You may upload gasoline receipts or toll receipts as supporting documents above.
                  </p>
                </div>
              </>
            ) : (
              <div className="grid grid-cols-2 gap-4">
                <Input
                  label="Amount"
                  type="number"
                  step="0.01"
                  value={formData.amountOriginal || ''}
                  onChange={(e) => setFormData({ ...formData, amountOriginal: parseFloat(e.target.value) || 0 })}
                  required
                />
                <Select
                  label="Currency"
                  value={formData.currencyOriginal}
                  options={[
                    { value: 'EUR', label: 'EUR' },
                    { value: 'USD', label: 'USD' },
                    { value: 'GBP', label: 'GBP' },
                    { value: 'PLN', label: 'PLN' },
                    { value: 'CZK', label: 'CZK' },
                    { value: 'HUF', label: 'HUF' },
                    { value: 'RON', label: 'RON' },
                  ]}
                  onChange={(e) => setFormData({ ...formData, currencyOriginal: e.target.value })}
                />
              </div>
            )}

            {formData.modeOfTransport === 'PLANE' && (
              <div className="grid grid-cols-2 gap-4">
                <Input
                  label="Flight Number"
                  value={formData.flightNumber}
                  onChange={(e) => setFormData({ ...formData, flightNumber: e.target.value })}
                  placeholder="e.g., KL1234"
                />
                <Input
                  label="Booking Reference"
                  value={formData.bookingReference}
                  onChange={(e) => setFormData({ ...formData, bookingReference: e.target.value })}
                  placeholder="e.g., ABC123"
                />
              </div>
            )}

            <div className="flex justify-end gap-3 pt-4 border-t border-gray-100">
              <Button type="button" variant="secondary" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" loading={uploadAndCreateMutation.isPending}>
                Add Travel Item
              </Button>
            </div>
          </>
        )}
      </form>
    </Modal>
  );
}

// Boarding Pass Upload Modal — the file is stored as a boarding pass and attached to the flight
function BoardingPassUploadModal({
  isOpen,
  onClose,
  token,
  travelItem,
}: {
  isOpen: boolean;
  onClose: () => void;
  token: string;
  travelItem: TravelItem | null;
}) {
  const queryClient = useQueryClient();
  const [uploading, setUploading] = useState(false);

  const handleUpload = async (file: File) => {
    setUploading(true);
    try {
      await participantApi.uploadDocument(token, file, 'FLIGHT_BOARDING_PASS', travelItem?.id);
      await queryClient.refetchQueries({ queryKey: ['participant-auth'] });
      toast.success('Boarding pass added to this flight');
      onClose();
    } catch (err) {
      toast.error(err instanceof Error && err.message ? err.message : 'Failed to upload boarding pass');
    }
    setUploading(false);
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Upload Boarding Pass">
      <div className="space-y-4">
        <p className="text-sm text-gray-600">
          Please upload your boarding pass{travelItem ? <> for <strong>{travelItem.fromLocation} → {travelItem.toLocation}</strong></> : ''}.
          This can be a screenshot, photo, or PDF of your boarding pass.
        </p>

        <div className="border-2 border-dashed border-gray-200 rounded-xl p-8">
          {uploading ? (
            <div className="text-center">
              <Loader2 className="w-8 h-8 text-primary-500 animate-spin mx-auto mb-2" />
              <p className="text-sm text-gray-600">Uploading...</p>
            </div>
          ) : (
            <label className="cursor-pointer flex flex-col items-center">
              <Ticket className="w-12 h-12 text-gray-400 mb-3" />
              <span className="text-gray-700 font-medium">Click to upload boarding pass</span>
              <span className="text-sm text-gray-500 mt-1">PDF, JPG, PNG or iPhone photo, up to 10MB</span>
              <input
                type="file"
                className="hidden"
                accept={acceptWithIphonePhotos('.pdf,.jpg,.jpeg,.png,.webp')}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleUpload(file);
                  e.target.value = '';
                }}
              />
            </label>
          )}
        </div>

        <div className="flex justify-end">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function Step3Confirm({
  data,
  token,
  onBack,
  onFixItem,
}: {
  data: ParticipantAuthResponse;
  token: string;
  onBack: () => void;
  onFixItem?: (travelItemId: string) => void;
}) {
  const queryClient = useQueryClient();
  const [bankDetails, setBankDetails] = useState({
    bankAccountIban: data.participant.bankAccountIban || '',
    bankAccountHolderName: data.participant.bankAccountHolderName || '',
    bankAccountBic: data.participant.bankAccountBic || '',
    bankName: data.participant.bankName || '',
    personalAddress: data.participant.personalAddress || '',
    personalCity: data.participant.personalCity || '',
    personalPostalCode: data.participant.personalPostalCode || '',
    personalCountry: data.participant.personalCountry || '',
  });
  const [confirmations, setConfirmations] = useState({
    dataCorrect: false,
    erasmusRules: false,
    ibanCorrect: false,
  });
  const [showDeclarationModal, setShowDeclarationModal] = useState(false);
  const [selectedMissingDoc, setSelectedMissingDoc] = useState<DocumentType | null>(null);
  const [declarationTravelItem, setDeclarationTravelItem] = useState<TravelItem | null>(null);
  const [viewingDocument, setViewingDocument] = useState<Document | null>(null);
  const [submitAttempted, setSubmitAttempted] = useState(false);
  // Green travel declaration: signature captured here and sent with the submission
  const needsGreenSignature =
    !!data.requireGreenTravelDeclaration && !!data.greenTravel && !data.greenTravelDeclaration;
  const [greenSignature, setGreenSignature] = useState<string | null>(null);

  // Find flights missing boarding passes (no boarding pass or airline declaration, and no
  // declaration of travel where the project accepts one)
  const declarationsAllowed = !data.requireAirlineDeclaration;
  const declarationsOfTravel = data.declarationsOfTravel || [];
  const flightsMissingBoardingPass = data.travelItems.filter((item) => {
    if (item.modeOfTransport !== 'PLANE') return false;

    // A boarding pass or airline declaration (per flight when the project requires the airline's)
    const hasBoardingPass = flightHasProof(item, data.documents, !declarationsAllowed);

    // Check if there's a declaration of travel for this item
    const hasDeclaration = declarationsAllowed && declarationsOfTravel.some((dec) => dec.travelItemId === item.id);

    return !hasBoardingPass && !hasDeclaration;
  });

  const updateBankMutation = useMutation({
    mutationFn: () => participantApi.updateBankDetails(token, bankDetails),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['participant-auth'] });
    },
  });

  // Practice project: made-up bank details for the participant the organiser plays
  const sampleBank = data.practice?.sampleBankDetails ?? null;
  const fillSampleBankMutation = useMutation({
    mutationFn: () => participantApi.updateBankDetails(token, sampleBank!),
    onSuccess: () => {
      setBankDetails({ ...sampleBank! });
      queryClient.invalidateQueries({ queryKey: ['participant-auth'] });
    },
    onError: () => toast.error('Could not fill in the sample bank details'),
  });

  const createDeclarationMutation = useMutation({
    mutationFn: (decData: { missingDocumentType: DocumentType; description: string; reason: string; place: string }) =>
      participantApi.createDeclaration(token, decData),
    onSuccess: () => {
      queryClient.refetchQueries({ queryKey: ['participant-auth'] });
      toast.success('Declaration submitted');
      setShowDeclarationModal(false);
    },
  });

  const markCompleteMutation = useMutation({
    mutationFn: () => participantApi.markComplete(token, greenSignature ? { greenTravelSignature: greenSignature } : undefined),
    onSuccess: (result) => {
      if ('success' in result && result.success) {
        queryClient.invalidateQueries({ queryKey: ['participant-auth'] });
        toast.success('Reimbursement submitted successfully!');
      } else if ('missingItems' in result) {
        const first = result.missingItems[0];
        toast.error(first ? `Missing: ${first.description}` : 'Please complete all required items');
      }
    },
    onError: () => {
      toast.error('Failed to submit. Please check all required fields.');
    },
  });

  const validation = data.validation;

  const canSubmit =
    validation.isComplete &&
    confirmations.dataCorrect &&
    confirmations.erasmusRules &&
    confirmations.ibanCorrect &&
    (!needsGreenSignature || !!greenSignature) &&
    bankDetails.bankAccountIban &&
    bankDetails.bankAccountHolderName &&
    bankDetails.bankAccountBic;

  // Display IBAN grouped in 4-char blocks for readability (stored value stays space-free)
  const formattedIban = (bankDetails.bankAccountIban || '')
    .replace(/\s+/g, '')
    .toUpperCase()
    .replace(/(.{4})/g, '$1 ')
    .trim();

  return (
    <>
      <Card>
        <CardHeader>
          <h2 className="text-xl font-bold text-gray-900">Confirm & Submit</h2>
          <p className="text-gray-500 mt-1">
            Please provide your bank details and confirm your submission.
          </p>
        </CardHeader>
        <CardContent>
          {/* Amount to receive hero */}
          <div className="rounded-3xl p-6 text-white bg-gradient-to-br from-primary-600 to-fuchsia-500 shadow-lg mb-6">
            <p className="text-sm text-white/85 font-medium">Amount to receive</p>
            <p className="text-4xl font-bold mt-1">
              {formatCurrency(data.reimbursementSummary?.amountToReimburse || 0)}
            </p>
            {(data.reimbursementSummary?.greenTravelExtraEur || 0) > 0 ? (
              <p className="text-white/75 text-xs mt-2">
                Travel {formatCurrency(data.reimbursementSummary?.totalEur || 0)}
                {data.maxReimbursementForCountry ? ` (max ${formatCurrency(data.maxReimbursementForCountry)})` : ''}
                {' '}+ green travel extra {formatCurrency(data.reimbursementSummary?.greenTravelExtraEur || 0)}
              </p>
            ) : (data.reimbursementSummary?.totalEur || 0) !==
              (data.reimbursementSummary?.amountToReimburse || 0) && (
              <p className="text-white/75 text-xs mt-2">
                Total travel costs {formatCurrency(data.reimbursementSummary?.totalEur || 0)} · capped at your country maximum
              </p>
            )}
            {data.greenTravel && !(data.reimbursementSummary?.greenTravelExtraEur || 0) && (() => {
              const n = data.documents.filter(isReceiptDocument).length;
              return (
                <p className="text-white/85 text-xs mt-2 bg-white/10 rounded-xl px-3 py-2">
                  <strong>Food &amp; accommodation:</strong> {n} receipt{n === 1 ? '' : 's'} uploaded. Your organisation decides this
                  amount and will email you once it is added. You can still add receipts after submitting.
                </p>
              );
            })()}
          </div>

          {/* Missing Items Warning — hide bank-related items until user tries to submit */}
          {!validation.isComplete && (() => {
            const visibleItems = validation.missingItems.filter(item => {
              if (!submitAttempted) {
                const lower = item.description.toLowerCase();
                if (lower.includes('bank') || lower.includes('iban') || lower.includes('holder')) return false;
              }
              return true;
            });
            if (visibleItems.length === 0) return null;
            return (
            <div className="mb-6 p-4 bg-amber-50 border border-amber-200 rounded-xl">
              <div className="flex items-start gap-3">
                <AlertCircle className="w-5 h-5 text-amber-500 mt-0.5 flex-shrink-0" />
                <div>
                  <h4 className="font-semibold text-amber-800">Missing Items</h4>
                  <ul className="mt-2 space-y-1">
                    {visibleItems.map((item, i) => {
                      // Show the trip's route so the participant knows which item to fix
                      const linkedItem = item.travelItemId
                        ? data.travelItems.find((t) => t.id === item.travelItemId)
                        : undefined;
                      return (
                        <li key={i} className="text-sm text-amber-700 flex items-center gap-2 flex-wrap">
                          <span>
                            • {item.description}
                            {linkedItem && !item.description.includes('→') && (
                              <span className="font-medium"> ({linkedItem.fromLocation} → {linkedItem.toLocation})</span>
                            )}
                          </span>
                          {item.travelItemId && onFixItem && (
                            <button
                              onClick={() => onFixItem(item.travelItemId!)}
                              className="text-xs font-semibold text-amber-700 hover:text-amber-900 underline"
                            >
                              Fix this trip
                            </button>
                          )}
                          {item.type === 'document' && item.documentType === 'FLIGHT_BOARDING_PASS' && linkedItem ? (
                            // Boarding pass: upload it, add the airline's declaration, or (where accepted) sign one
                            <button
                              onClick={() => setDeclarationTravelItem(linkedItem)}
                              className="text-xs text-amber-600 hover:text-amber-800 underline"
                            >
                              {declarationsAllowed ? 'Add boarding pass or declaration' : 'Add boarding pass or airline declaration'}
                            </button>
                          ) : item.type === 'document' && item.documentType && (item.documentType !== 'FLIGHT_BOARDING_PASS' || declarationsAllowed) ? (
                            <button
                              onClick={() => {
                                setSelectedMissingDoc(item.documentType!);
                                setShowDeclarationModal(true);
                              }}
                              className="text-xs text-amber-600 hover:text-amber-800 underline"
                            >
                              Sign declaration
                            </button>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              </div>
            </div>
            );
          })()}

          {/* Flights Missing Boarding Pass Warning */}
          {flightsMissingBoardingPass.length > 0 && (
            <div className="mb-6 p-4 bg-blue-50 border border-blue-200 rounded-xl">
              <div className="flex items-start gap-3">
                <Plane className="w-5 h-5 text-blue-500 mt-0.5 flex-shrink-0" />
                <div className="flex-1">
                  <h4 className="font-semibold text-blue-800">
                    Flights Without Boarding Pass
                  </h4>
                  <p className="text-sm text-blue-700 mt-1">
                    {declarationsAllowed
                      ? "The following flights don't have a boarding pass. You can either upload one or sign a declaration on honor."
                      : `The following flights don't have a boarding pass. Upload it, or a written declaration from the airline that you took the flight. ${data.project.organisation?.name || 'Your organisation'} doesn't accept a declaration on honour for flights.`}
                  </p>
                  <ul className="mt-3 space-y-2">
                    {flightsMissingBoardingPass.map((item) => (
                      <li
                        key={item.id}
                        className="flex items-center justify-between bg-white p-3 rounded-lg border border-blue-100"
                      >
                        <div>
                          <p className="text-sm font-medium text-gray-900">
                            {item.fromLocation} → {item.toLocation}
                          </p>
                          <p className="text-xs text-gray-500">
                            {new Date(item.departureDate).toLocaleDateString()}
                            {item.flightNumber && ` • ${item.flightNumber}`}
                          </p>
                        </div>
                        <button
                          onClick={() => setDeclarationTravelItem(item)}
                          className="text-sm text-blue-600 hover:text-blue-800 font-medium whitespace-nowrap pl-3"
                        >
                          {declarationsAllowed ? 'Sign Declaration' : 'Add proof'}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          )}

          {/* Bank Details */}
          <div className="rounded-2xl border border-gray-200 bg-white shadow-sm p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <h3 className="font-bold text-gray-900">Bank details</h3>
              {sampleBank && !bankDetails.bankAccountIban && (
                <button
                  type="button"
                  onClick={() => fillSampleBankMutation.mutate()}
                  disabled={fillSampleBankMutation.isPending}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary-50 text-primary-700 text-sm font-medium hover:bg-primary-100 transition-colors disabled:opacity-60"
                  data-practice-bank
                >
                  {fillSampleBankMutation.isPending ? 'Filling in…' : 'Fill in sample details'}
                </button>
              )}
            </div>
            <div className="space-y-4">
              <Input
                label={<span className="text-[10px] font-semibold tracking-widest text-gray-400 uppercase">IBAN</span>}
                value={bankDetails.bankAccountIban}
                onChange={(e) =>
                  setBankDetails({ ...bankDetails, bankAccountIban: e.target.value })
                }
                onBlur={() => {
                  // Strip spaces so the stored IBAN is always space-free, then save.
                  const cleaned = (bankDetails.bankAccountIban || '').replace(/\s+/g, '').toUpperCase();
                  if (cleaned !== bankDetails.bankAccountIban) {
                    setBankDetails({ ...bankDetails, bankAccountIban: cleaned });
                  }
                  // Reset the IBAN confirmation if the value changed since they last confirmed.
                  setConfirmations((c) => ({ ...c, ibanCorrect: false }));
                  updateBankMutation.mutate();
                }}
                placeholder="DE89 3704 0044 0532 0130 00"
              />
              <Input
                label={<span className="text-[10px] font-semibold tracking-widest text-gray-400 uppercase">Account holder</span>}
                value={bankDetails.bankAccountHolderName}
                onChange={(e) =>
                  setBankDetails({ ...bankDetails, bankAccountHolderName: e.target.value })
                }
                onBlur={() => updateBankMutation.mutate()}
                placeholder="John Doe"
              />
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-1">
                    <label className="text-[10px] font-semibold tracking-widest text-gray-400 uppercase">
                      BIC
                    </label>
                    <div className="relative group">
                      <HelpCircle className="w-3.5 h-3.5 text-gray-400 cursor-help" />
                      <div className="absolute left-1/2 -translate-x-1/2 bottom-full mb-2 px-3 py-2 bg-gray-900 text-white text-xs rounded-lg opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none w-64 z-10">
                        The BIC (Bank Identifier Code) is an 8-11 character code. You can find it on your bank statement, in your banking app, or by searching &quot;[your bank name] BIC code&quot;.
                        <div className="absolute left-1/2 -translate-x-1/2 top-full w-0 h-0 border-l-4 border-r-4 border-t-4 border-l-transparent border-r-transparent border-t-gray-900"></div>
                      </div>
                    </div>
                  </div>
                  <Input
                    value={bankDetails.bankAccountBic}
                    onChange={(e) =>
                      setBankDetails({ ...bankDetails, bankAccountBic: e.target.value })
                    }
                    onBlur={() => updateBankMutation.mutate()}
                    placeholder="COBADEFFXXX"
                    required
                  />
                </div>
                <Input
                  label={<span className="text-[10px] font-semibold tracking-widest text-gray-400 uppercase">Bank</span>}
                  value={bankDetails.bankName}
                  onChange={(e) =>
                    setBankDetails({ ...bankDetails, bankName: e.target.value })
                  }
                  onBlur={() => updateBankMutation.mutate()}
                  placeholder="e.g., Commerzbank"
                />
              </div>
            </div>
          </div>

          {/* Personal Address */}
          <div className="mt-4 rounded-2xl border border-gray-200 bg-white shadow-sm p-4 sm:p-5 space-y-4">
            <h3 className="font-bold text-gray-900">Personal address</h3>
            <div className="space-y-4">
              <div>
                <Input
                  label={<span className="text-[10px] font-semibold tracking-widest text-gray-400 uppercase">Street address</span>}
                  value={bankDetails.personalAddress}
                  onChange={(e) =>
                    setBankDetails({ ...bankDetails, personalAddress: e.target.value })
                  }
                  onBlur={() => updateBankMutation.mutate()}
                  placeholder="e.g., Hauptstrasse 1"
                />
              </div>
              <Input
                label={<span className="text-[10px] font-semibold tracking-widest text-gray-400 uppercase">City</span>}
                value={bankDetails.personalCity}
                onChange={(e) =>
                  setBankDetails({ ...bankDetails, personalCity: e.target.value })
                }
                onBlur={() => updateBankMutation.mutate()}
                placeholder="e.g., Berlin"
              />
              <div className="grid grid-cols-2 gap-4">
                <Input
                  label={<span className="text-[10px] font-semibold tracking-widest text-gray-400 uppercase">Postal code</span>}
                  value={bankDetails.personalPostalCode}
                  onChange={(e) =>
                    setBankDetails({ ...bankDetails, personalPostalCode: e.target.value })
                  }
                  onBlur={() => updateBankMutation.mutate()}
                  placeholder="e.g., 10115"
                />
                <Input
                  label={<span className="text-[10px] font-semibold tracking-widest text-gray-400 uppercase">Country</span>}
                  value={bankDetails.personalCountry}
                  onChange={(e) =>
                    setBankDetails({ ...bankDetails, personalCountry: e.target.value })
                  }
                  onBlur={() => updateBankMutation.mutate()}
                  placeholder="e.g., Germany"
                />
              </div>
            </div>
          </div>

          {/* Confirmations — tappable card rows with gradient check tiles */}
          <div className="mt-6 space-y-3">
            {([
              {
                key: 'ibanCorrect' as const,
                disabled: !bankDetails.bankAccountIban,
                content: bankDetails.bankAccountIban ? (
                  <>
                    I confirm my bank account IBAN{' '}
                    <span className="font-mono font-semibold tracking-wide">{formattedIban}</span>{' '}
                    is correct. This is the account the reimbursement will be paid to.
                  </>
                ) : (
                  <span className="text-gray-500">Enter your IBAN above to confirm it.</span>
                ),
              },
              {
                key: 'dataCorrect' as const,
                disabled: false,
                content: <>Information is correct to the best of my knowledge.</>,
              },
              {
                key: 'erasmusRules' as const,
                disabled: false,
                content: <>I understand the Erasmus+ reimbursement rules.</>,
              },
            ]).map(({ key, disabled, content }) => (
              <label
                key={key}
                className={clsx(
                  'flex items-start gap-3 p-4 rounded-2xl border bg-white shadow-sm transition-colors',
                  disabled ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer',
                  confirmations[key] ? 'border-primary-200' : 'border-gray-200'
                )}
              >
                <input
                  type="checkbox"
                  checked={confirmations[key]}
                  disabled={disabled}
                  onChange={(e) => setConfirmations({ ...confirmations, [key]: e.target.checked })}
                  className="sr-only"
                />
                <span
                  className={clsx(
                    'w-6 h-6 rounded-lg flex items-center justify-center flex-shrink-0 transition-all',
                    confirmations[key]
                      ? 'bg-gradient-to-br from-primary-600 to-fuchsia-500 text-white'
                      : 'border-2 border-gray-300 bg-white'
                  )}
                >
                  {confirmations[key] && <CheckCircle className="w-4 h-4" />}
                </span>
                <span className="text-sm text-gray-800">{content}</span>
              </label>
            ))}
          </div>

          {/* Green travel declaration — signed here, PDF generated on submit */}
          {needsGreenSignature && (
            <div className="mt-6 rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4 sm:p-5">
              <h3 className="font-bold text-gray-900">Green travel declaration</h3>
              <p className="text-sm text-gray-600 mt-1">
                You are registered as a green traveller. Please confirm by signing below; we generate a signed
                declaration on honour with your trips and attach it to your file.
              </p>
              <div className="mt-3 bg-white rounded-xl border border-gray-200 p-3 text-sm text-gray-700 italic">
                “I declare on my honour that I used low-emission means of transport (train, bus, car-pooling, bicycle)
                for the main part of my round trip to “{data.project.name}”, as listed in my travel items, and that I keep
                my original tickets for five years and will provide them on request.”
              </div>
              <ul className="mt-2 text-xs text-gray-500 space-y-0.5">
                {data.travelItems.filter((t) => !t.excludedFromReimbursement).map((t) => (
                  <li key={t.id}>• {formatDate(t.departureDate)} — {t.fromLocation} → {t.toLocation} ({t.modeOfTransport.toLowerCase()})</li>
                ))}
              </ul>
              <div className="mt-3">
                <SignaturePad onSignatureChange={setGreenSignature} />
              </div>
              {!greenSignature && (
                <p className="text-xs text-amber-700 mt-2">Sign above to be able to submit.</p>
              )}
            </div>
          )}

          {/* Navigation */}
          <div className="mt-8 flex items-stretch gap-3">
            <button
              type="button"
              onClick={onBack}
              className="w-14 rounded-2xl bg-white border border-gray-200 flex items-center justify-center text-gray-600 hover:bg-gray-50 transition-colors flex-shrink-0"
              aria-label="Back to travel items"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => { setSubmitAttempted(true); markCompleteMutation.mutate(); }}
              disabled={!canSubmit || markCompleteMutation.isPending}
              className="flex-1 rounded-2xl py-3.5 font-semibold text-white text-lg bg-gradient-to-r from-primary-600 to-fuchsia-500 shadow-lg disabled:opacity-50 flex items-center justify-center gap-2 transition-opacity"
            >
              {markCompleteMutation.isPending ? (
                <><Loader2 className="w-5 h-5 animate-spin" /> Submitting…</>
              ) : (
                'Submit reimbursement'
              )}
            </button>
          </div>

          {/* GDPR Notice */}
          <p className="mt-6 text-xs text-gray-400 text-center">
            Your data is handled according to GDPR regulations. Only the project team will have access to your information. Data will be stored for reimbursement and auditing purposes and will be removed after a reasonable period.
          </p>
        </CardContent>
      </Card>

      {/* Declaration Modal */}
      <DeclarationModal
        isOpen={showDeclarationModal}
        onClose={() => setShowDeclarationModal(false)}
        documentType={selectedMissingDoc}
        participantName={`${data.participant.firstName} ${data.participant.lastName}`}
        projectName={data.project.name}
        onSubmit={(decData) => createDeclarationMutation.mutate(decData)}
        isLoading={createDeclarationMutation.isPending}
      />

      {/* Missing boarding pass: upload it, the airline's declaration, or (where accepted) sign a declaration */}
      {declarationTravelItem && (
        <MissingBoardingPassModal
          isOpen={true}
          onClose={() => setDeclarationTravelItem(null)}
          token={token}
          travelItem={declarationTravelItem}
          declarationsAllowed={declarationsAllowed}
          documents={data.documents}
          participantName={`${data.participant.firstName} ${data.participant.lastName}`}
          participantCountry={data.participant.country}
          organisation={data.project.organisation}
          onViewDocument={setViewingDocument}
        />
      )}

      {/* Document Viewer Modal for Step 3 */}
      {viewingDocument && (
        <DocumentViewModal
          document={viewingDocument}
          token={token}
          onClose={() => setViewingDocument(null)}
        />
      )}
    </>
  );
}

// Document View Modal - shows document in a popup
function DocumentViewModal({
  document,
  token,
  onClose,
}: {
  document: Document | null;
  token: string;
  onClose: () => void;
}) {
  const [fileUrl, setFileUrl] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Fetch signed URL when document changes
  useEffect(() => {
    if (!document) {
      setFileUrl(null);
      setError(null);
      return;
    }

    setIsLoading(true);
    setError(null);

    participantApi.getDocumentUrl(token, document.id)
      .then((result) => {
        setFileUrl(result.url);
      })
      .catch((err) => {
        console.error('Failed to get document URL:', err);
        setError('Failed to load document. Please try again.');
      })
      .finally(() => {
        setIsLoading(false);
      });
  }, [document?.id, token]);

  if (!document) return null;

  const isImage = document.mimeType.startsWith('image/');
  const isPdf = document.mimeType === 'application/pdf';

  return (
    <Modal isOpen={!!document} onClose={onClose} title={document.renamedFilename} zIndex={60}>
      <div className="max-h-[70vh] overflow-auto">
        {isLoading && (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="w-8 h-8 text-primary-600 animate-spin" />
            <span className="ml-3 text-gray-600">Loading document...</span>
          </div>
        )}
        {error && (
          <div className="text-center py-8">
            <AlertCircle className="w-16 h-16 text-red-300 mx-auto mb-4" />
            <p className="text-red-600">{error}</p>
          </div>
        )}
        {!isLoading && !error && fileUrl && (
          <>
            {isImage && (
              <img
                src={fileUrl}
                alt={document.renamedFilename}
                className="w-full h-auto rounded-lg"
              />
            )}
            {isPdf && (
              <iframe
                src={fileUrl}
                title={document.renamedFilename}
                className="w-full h-[60vh] rounded-lg border border-gray-200"
              />
            )}
            {!isImage && !isPdf && (
              <div className="text-center py-8">
                <FileText className="w-16 h-16 text-gray-300 mx-auto mb-4" />
                <p className="text-gray-600">This file type cannot be previewed.</p>
                <a
                  href={fileUrl}
                  download={document.originalFilename}
                  className="text-primary-600 hover:text-primary-700 mt-2 inline-block"
                >
                  Download File
                </a>
              </div>
            )}
          </>
        )}
      </div>
      <div className="mt-4 flex justify-end gap-2">
        {isPdf && fileUrl && (
          <a
            href={fileUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center px-4 py-2 border border-gray-300 text-sm font-medium rounded-lg text-gray-700 bg-white hover:bg-gray-50 transition-colors"
          >
            <ExternalLink className="w-4 h-4 mr-2" />
            Open in New Tab
          </a>
        )}
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      </div>
    </Modal>
  );
}

function DeclarationModal({
  isOpen,
  onClose,
  documentType,
  participantName,
  projectName,
  onSubmit,
  isLoading,
}: {
  isOpen: boolean;
  onClose: () => void;
  documentType: DocumentType | null;
  participantName: string;
  projectName: string;
  onSubmit: (data: { missingDocumentType: DocumentType; description: string; reason: string; place: string }) => void;
  isLoading: boolean;
}) {
  const [formData, setFormData] = useState({
    description: '',
    reason: '',
    place: '',
  });

  if (!documentType) return null;

  const docTypeLabels: Record<DocumentType, string> = {
    FLIGHT_INVOICE: 'Flight Invoice',
    FLIGHT_BOARDING_PASS: 'Boarding Pass',
    AIRLINE_DECLARATION: 'Airline Declaration',
    TRAIN_TICKET: 'Train Ticket',
    BUS_TICKET: 'Bus Ticket',
    FUEL_RECEIPT: 'Fuel Receipt',
    GREEN_TRAVEL_DECLARATION: 'Green Travel Declaration',
    HOTEL_INVOICE: 'Hotel Invoice',
    MEAL_RECEIPT: 'Meal Receipt',
    BANK_TRANSACTION: 'Bank Transaction',
    LUGGAGE_INVOICE: 'Luggage Invoice',
    INTERRAIL_PASS: 'Interrail Pass',
    OTHER: 'Other Document',
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSubmit({
      missingDocumentType: documentType,
      ...formData,
    });
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Declaration on Honor" size="lg">
      <form onSubmit={handleSubmit} className="space-y-6">
        <div className="p-4 bg-amber-50 rounded-xl">
          <p className="text-sm text-amber-800">
            I, <strong>{participantName}</strong>, participating in the project <strong>{projectName}</strong>,
            hereby declare that I cannot provide the following document:
          </p>
          <p className="font-semibold text-amber-900 mt-2">
            {docTypeLabels[documentType]}
          </p>
        </div>

        <Input
          label="Description of the missing document"
          value={formData.description}
          onChange={(e) => setFormData({ ...formData, description: e.target.value })}
          placeholder="e.g., Boarding pass for flight KL1234 on September 15"
          required
        />

        <div>
          <label className="label">Reason why it cannot be provided</label>
          <textarea
            className="input min-h-[100px]"
            value={formData.reason}
            onChange={(e) => setFormData({ ...formData, reason: e.target.value })}
            placeholder="e.g., I lost the physical boarding pass and the airline's website no longer allows downloading it after the flight"
            required
          />
        </div>

        <Input
          label="Place of declaration"
          value={formData.place}
          onChange={(e) => setFormData({ ...formData, place: e.target.value })}
          placeholder="e.g., Warsaw, Poland"
          required
        />

        <p className="text-xs text-gray-500">
          Date: {formatDate(new Date())}
        </p>

        <div className="flex justify-end gap-3 pt-4 border-t border-gray-100">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={isLoading}>
            Sign Declaration
          </Button>
        </div>
      </form>
    </Modal>
  );
}
