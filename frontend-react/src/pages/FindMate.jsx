import { useState, useEffect, useRef, useMemo } from 'react';
import { useAuth } from '../context/AuthContext';
import {
  useFollowing,
  useMetadataOptions,
  usePeerMatches,
  useSearchUsers,
  useFollowUser,
} from '../hooks/usePeerMatches';
import { voiceService } from '../services/voiceService';
import { chatService } from '../services/chatService';
import { matchService } from '../services/matchService';
import { Search, Mic, MapPin, Star, Square, X, Globe, Loader2, MessageSquare, GitBranch, ChevronDown, ChevronUp, SlidersHorizontal, UserPlus, Check } from 'lucide-react';
import { getAvatarUrl } from '../utils/avatar';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import ForceGraph2D from 'react-force-graph-2d';
import { useDebounce } from '../hooks/useDebounce';
const LANGUAGE_OPTIONS = [
  { code: 'en-IN', label: 'English' },
  { code: 'hi-IN', label: 'Hindi' },
  { code: 'ta-IN', label: 'Tamil' },
  { code: 'te-IN', label: 'Telugu' },
  { code: 'kn-IN', label: 'Kannada' },
  { code: 'ml-IN', label: 'Malayalam' },
  { code: 'mr-IN', label: 'Marathi' },
  { code: 'bn-IN', label: 'Bengali' },
  { code: 'gu-IN', label: 'Gujarati' },
  { code: 'pa-IN', label: 'Punjabi' },
];

const SORT_OPTIONS = [
  { value: 'relevance', label: 'Relevance' },
  { value: 'rating', label: 'Highest Rating' },
  { value: 'name', label: 'Name (A–Z)' },
];

const RECORDER_MIME_OPTIONS = [
  { mimeType: 'audio/webm;codecs=opus', extension: 'webm' },
  { mimeType: 'audio/webm', extension: 'webm' },
  { mimeType: 'audio/mp4', extension: 'm4a' },
  { mimeType: 'audio/ogg;codecs=opus', extension: 'ogg' },
  { mimeType: '', extension: 'webm' },
];

const getSupportedRecorderFormat = () => {
  if (typeof MediaRecorder === 'undefined') return null;
  return RECORDER_MIME_OPTIONS.find(({ mimeType }) => !mimeType || MediaRecorder.isTypeSupported(mimeType));
};

const normalizeMate = (record) => {
  const user = record?.tutor || record?.user || record || {};
  return {
    ...user,
    uid: user.uid || record.uid,
    sharedSkills: record.sharedSkills || user.sharedSkills || [],
    teaches: user.teaches || record.teaches || record.sharedSkills || [],
    learns: user.learns || record.learns || [],
    activityScore: record.activityScore || user.activityScore || 0,
    sameCollege: record.sameCollege ?? user.sameCollege,
  };
};

const isNewMember = (createdAt) => {
  const timestamp = typeof createdAt === 'number' ? createdAt : Date.parse(createdAt);
  const ageMs = Date.now() - timestamp;
  return Number.isFinite(timestamp) && ageMs >= 0 && ageMs <= 10 * 24 * 60 * 60 * 1000;
};

// ─── Why Matched Graph (Force Directed Modal) ──────────────────────────
const MatchGraph = ({ mate, currentUserName = 'You', onClose }) => {
  const containerRef = useRef(null);
  const [dimensions, setDimensions] = useState({ width: 400, height: 300 });

  useEffect(() => {
    if (containerRef.current) {
      setDimensions({
        width: containerRef.current.clientWidth,
        height: containerRef.current.clientHeight
      });
    }
  }, []);

  const sharedSkills = mate.sharedSkills?.length
    ? mate.sharedSkills.slice(0, 3)
    : mate.teaches?.slice(0, 3) || ['Peer'];

  const nodes = [
    { id: 'user', name: currentUserName, type: 'person', color: '#DCFD8B', val: 20 },
    { id: 'peer', name: (mate.name || 'PEER').split(' ')[0], type: 'person', color: '#A78BFA', val: 20 },
  ];

  const links = [];

  sharedSkills.forEach((skill, i) => {
    const skillId = `skill-${i}`;
    nodes.push({ id: skillId, name: skill, type: 'skill', color: '#E5E7EB', val: 12 });
    links.push({ source: 'user', target: skillId, color: '#DCFD8B' });
    links.push({ source: skillId, target: 'peer', color: '#A78BFA' });
  });

  const graphData = { nodes, links };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.95 }}
        className="bg-white dark:bg-surface-container rounded-3xl p-6 w-full max-w-2xl shadow-2xl border border-gray-200 dark:border-surface-raised relative"
      >
        <button 
          onClick={onClose} 
          className="absolute top-4 right-4 text-gray-400 hover:text-gray-600 dark:hover:text-on-surface z-10 transition-colors"
        >
          <X size={24} />
        </button>

        <div className="mb-4 flex items-center gap-2">
          <GitBranch size={18} className="text-green-600 dark:text-success-lime" />
          <h3 className="font-headline-md text-gray-900 dark:text-on-surface">Why matched?</h3>
        </div>

        <div 
          ref={containerRef} 
          className="w-full h-[400px] bg-gray-50 dark:bg-black/30 rounded-2xl overflow-hidden border border-gray-100 dark:border-surface-raised"
        >
          {dimensions.width > 0 && (
            <ForceGraph2D
              width={dimensions.width}
              height={dimensions.height}
              graphData={graphData}
              nodeLabel="name"
              nodeColor="color"
              nodeRelSize={6}
              linkColor="color"
              linkWidth={2}
              linkDirectionalParticles={2}
              linkDirectionalParticleSpeed={0.01}
              nodeCanvasObject={(node, ctx, globalScale) => {
                const label = node.name;
                const fontSize = 12/globalScale;
                const isDarkGraph = document.documentElement.classList.contains('dark')
                  || window.matchMedia?.('(prefers-color-scheme: dark)').matches;
                ctx.font = `bold ${fontSize}px Sans-Serif`;
                const labelY = node.y + (node.val / 2) + fontSize;

                ctx.fillStyle = node.color;
                ctx.beginPath();
                ctx.arc(node.x, node.y, node.val / 2, 0, 2 * Math.PI, false);
                ctx.fill();

                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.lineWidth = 4 / globalScale;
                ctx.strokeStyle = isDarkGraph ? 'rgba(8, 10, 15, 0.92)' : 'rgba(255, 255, 255, 0.92)';
                ctx.strokeText(label, node.x, labelY);
                ctx.fillStyle = isDarkGraph ? '#F8FAFC' : (node.type === 'skill' ? '#374151' : '#111827');
                ctx.fillText(label, node.x, labelY);
              }}
            />
          )}
        </div>
      </motion.div>
    </div>
  );
};

// ─── Match Card ───────────────────────────────────────────────────────────────
const MatchCard = ({
  mate,
  index,
  onFollow,
  onChat,
  onRequestMatch,
  isFollowed,
  isFollowPending,
  isChatPending,
  isRequested,
  isRequestPending,
}) => {
  const navigate = useNavigate();
  const [showGraph, setShowGraph] = useState(false);
  const newMember = isNewMember(mate.createdAt);
  const rating = Number(mate.averageRating) || 0;

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.07, duration: 0.35, ease: 'easeOut' }}
      className="relative bg-white dark:bg-surface-container rounded-xl p-5 flex flex-col gap-3 border border-gray-200 dark:border-surface-raised shadow-sm hover:shadow-md transition-shadow"
    >
      {newMember ? (
        <span
          role="img"
          aria-label="New member"
          title="New member"
          className="absolute top-3 right-3 z-10 inline-flex h-6 w-6 items-center justify-center rounded-full bg-amber-50 text-amber-500 dark:bg-amber-900/30 dark:text-amber-300"
        >
          <Star size={13} className="fill-current" />
        </span>
      ) : rating > 0 ? (
        <span
          title={`${rating.toFixed(1)} average rating`}
          aria-label={`${rating.toFixed(1)} average rating`}
          className="absolute top-3 right-3 z-10 inline-flex items-center gap-1 rounded-full bg-orange-50 px-2 py-1 text-xs font-semibold text-orange-600 dark:bg-surface-raised dark:text-warm-peach"
        >
          <Star size={12} className="fill-current" />
          {rating.toFixed(1)}
        </span>
      ) : null}

      {/* Top row: avatar + info + rating */}
      <div
        className="flex items-start gap-4 cursor-pointer"
        role="button"
        tabIndex={0}
        aria-label={`View profile of ${mate.name || 'Mate'}`}
        onClick={() => navigate(`/profile/${mate.uid}`)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            navigate(`/profile/${mate.uid}`);
          }
        }}
      >
        <img
          src={mate.photoUrl || getAvatarUrl(mate.name || 'Mate')}
          alt={mate.name || 'Mate'}
          className="w-16 h-16 rounded-full border-2 border-gray-200 dark:border-surface-raised object-cover flex-shrink-0"
        />
        <div className="min-w-0 flex-1 pr-5">
          <h4 className="font-headline-md text-[20px] leading-tight text-gray-900 dark:text-primary break-words [overflow-wrap:anywhere]">{mate.name || 'Unnamed Mate'}</h4>
          <div className="flex items-center gap-1 text-gray-500 dark:text-on-surface-variant font-label-md mt-1">
            <MapPin size={14} /> {mate.college || mate.department || 'Details unavailable'}
          </div>
          {(mate.department || mate.year) && (
            <p className="text-xs text-gray-500 dark:text-on-surface-variant mt-1">
              {[mate.department, mate.year].filter(Boolean).join(' • ')}
            </p>
          )}
        </div>
      </div>

      {/* Skills row */}
      <div className="flex flex-wrap gap-2">
        {(mate.sharedSkills?.length ? mate.sharedSkills : mate.teaches)?.slice(0, 3).map((skill, idx) => (
          <span key={idx} className="bg-gray-100 text-gray-700 dark:bg-surface-raised dark:text-on-surface text-xs px-2 py-1 rounded border border-gray-200 dark:border-outline-variant">
            {skill}
          </span>
        ))}
        {mate.teaches?.length > 3 && (
          <span className="bg-gray-100 dark:bg-surface-raised text-xs px-2 py-1 rounded text-gray-500">
            +{mate.teaches.length - 3}
          </span>
        )}
      </div>

      {/* Why matched toggle */}
      <button
        onClick={() => setShowGraph(v => !v)}
        className="flex items-center gap-1.5 text-xs font-label-md text-green-700 dark:text-success-lime hover:underline self-start transition-colors"
      >
        <GitBranch size={12} />
        Why matched?
        {showGraph ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
      </button>

      {/* Compatibility graph panel */}
      <AnimatePresence>
        {showGraph && <MatchGraph mate={mate} onClose={() => setShowGraph(false)} />}
      </AnimatePresence>

      {/* Action buttons */}
      <div className="flex w-full min-w-0 items-center gap-2">
        <button
          onClick={() => onFollow(mate.uid)}
          disabled={isFollowed || isFollowPending}
          className={`min-w-0 flex-1 whitespace-nowrap rounded-full px-3 py-2 text-sm font-semibold active:scale-95 transition-transform ${
            isFollowed || isFollowPending
              ? 'bg-gray-100 dark:bg-[#2A2A3A] text-gray-400 dark:text-gray-500 cursor-not-allowed shadow-none'
              : 'bg-success-lime text-green-900 shadow-[0_3px_0_#b3d266]'
          }`}
        >
          {isFollowPending ? 'Following...' : isFollowed ? 'Following' : 'Follow'}
        </button>
        <button
          onClick={() => onRequestMatch(mate)}
          disabled={isRequested || isRequestPending}
          type="button"
          title="Connect"
          aria-label="Connect"
          aria-busy={isRequestPending}
          className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border transition-transform active:scale-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7C3AED] ${
            isRequested || isRequestPending
              ? 'bg-gray-100 dark:bg-[#2A2A3A] text-gray-400 dark:text-gray-500 border-gray-200 dark:border-gray-700 cursor-not-allowed'
              : 'bg-white dark:bg-surface-raised text-gray-800 dark:text-on-surface border-gray-200 dark:border-outline-variant hover:border-[#7C3AED]'
          }`}
        >
          {isRequestPending ? <Loader2 size={16} className="animate-spin" /> : isRequested ? <Check size={17} /> : <UserPlus size={17} />}
        </button>
        <button
          onClick={() => onChat(mate)}
          disabled={isChatPending}
          type="button"
          title="Chat"
          aria-label="Chat"
          aria-busy={isChatPending}
          className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-purple-100 dark:bg-secondary-container/20 text-purple-700 dark:text-secondary border border-purple-200 dark:border-secondary-container/50 transition-transform active:scale-95 hover:bg-purple-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7C3AED] disabled:opacity-60 disabled:cursor-not-allowed"
        >
          {isChatPending ? <Loader2 size={16} className="animate-spin" /> : <MessageSquare size={17} />}
        </button>
      </div>
    </motion.div>
  );
};

// ─── Filter Panel ─────────────────────────────────────────────────────────────
const FilterPanel = ({ filters, onChange, onClear, onApply, allDepartments, allColleges }) => {
  return (
    <motion.div
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: 'auto' }}
      exit={{ opacity: 0, height: 0 }}
      transition={{ duration: 0.25, ease: 'easeOut' }}
      className="overflow-hidden"
    >
      <div className="bg-white dark:bg-surface-container border border-gray-200 dark:border-surface-raised rounded-2xl p-5 flex flex-col gap-4 shadow-lg">
        <div className="flex items-center justify-between">
          <h3 className="font-label-lg text-gray-900 dark:text-on-surface flex items-center gap-2">
            <SlidersHorizontal size={16} /> Filters
          </h3>
          <button
            onClick={onClear}
            className="text-xs font-medium text-red-500 hover:text-red-600 transition-colors"
          >
            Clear All
          </button>
        </div>

        {/* College */}
        <div>
          <label className="block text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-1.5">College</label>
          <select
            value={filters.college}
            onChange={e => onChange({ ...filters, college: e.target.value })}
            className="w-full bg-gray-50 dark:bg-surface-raised border border-gray-200 dark:border-outline-variant rounded-xl px-3 py-2.5 text-sm text-gray-900 dark:text-on-surface focus:outline-none focus:border-[#7C3AED] transition-colors"
          >
            <option value="">All Colleges</option>
            {allColleges.map(c => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </div>

        {/* Department */}
        <div>
          <label className="block text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-1.5">Department</label>
          <select
            value={filters.department}
            onChange={e => onChange({ ...filters, department: e.target.value })}
            className="w-full bg-gray-50 dark:bg-surface-raised border border-gray-200 dark:border-outline-variant rounded-xl px-3 py-2.5 text-sm text-gray-900 dark:text-on-surface focus:outline-none focus:border-[#7C3AED] transition-colors"
          >
            <option value="">All Departments</option>
            {allDepartments.map(d => (
              <option key={d} value={d}>{d}</option>
            ))}
          </select>
        </div>

        {/* Year */}
        <div>
          <label className="block text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-1.5">Year</label>
          <div className="flex gap-2">
            {['', '1', '2', '3', '4'].map(y => (
              <button
                key={y}
                type="button"
                onClick={() => onChange({ ...filters, year: y })}
                className={`flex-1 py-2 rounded-xl text-sm font-medium border transition-all ${
                  filters.year === y
                    ? 'bg-[#7C3AED] text-white border-[#7C3AED] shadow-[0_0_10px_rgba(124,58,237,0.3)]'
                    : 'bg-gray-50 dark:bg-surface-raised text-gray-600 dark:text-gray-400 border-gray-200 dark:border-outline-variant hover:border-[#7C3AED]'
                }`}
              >
                {y || 'All'}
              </button>
            ))}
          </div>
        </div>

        {/* Min Rating */}
        <div>
          <label className="block text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-1.5">
            Min Rating {filters.minRating > 0 ? `(${filters.minRating}+)` : ''}
          </label>
          <div className="flex gap-1.5">
            {[0, 1, 2, 3, 4, 5].map(r => (
              <button
                key={r}
                type="button"
                onClick={() => onChange({ ...filters, minRating: r })}
                className={`flex-1 py-2 rounded-xl text-sm font-medium border transition-all flex items-center justify-center gap-1 ${
                  filters.minRating === r
                    ? 'bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400 border-amber-300 dark:border-amber-700'
                    : 'bg-gray-50 dark:bg-surface-raised text-gray-500 dark:text-gray-400 border-gray-200 dark:border-outline-variant hover:border-amber-300'
                }`}
              >
                {r === 0 ? 'Any' : <><Star size={12} className={filters.minRating === r ? 'fill-current' : ''} /> {r}</>}
              </button>
            ))}
          </div>
        </div>

        {/* Sort */}
        <div>
          <label className="block text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-1.5">Sort By</label>
          <div className="flex gap-2">
            {SORT_OPTIONS.map(opt => (
              <button
                key={opt.value}
                type="button"
                onClick={() => onChange({ ...filters, sortBy: opt.value })}
                className={`flex-1 py-2 rounded-xl text-xs font-medium border transition-all ${
                  filters.sortBy === opt.value
                    ? 'bg-[#DCFD8B]/20 text-green-700 dark:text-success-lime border-[#DCFD8B]/50'
                    : 'bg-gray-50 dark:bg-surface-raised text-gray-500 dark:text-gray-400 border-gray-200 dark:border-outline-variant hover:border-[#DCFD8B]/50'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Apply */}
        <button
          onClick={onApply}
          className="w-full py-2.5 rounded-xl bg-[#7C3AED] text-white font-bold text-sm hover:bg-[#6D28D9] transition-colors active:scale-[0.98]"
        >
          Apply Filters
        </button>
      </div>
    </motion.div>
  );
};

// ─── Page ─────────────────────────────────────────────────────────────────────
const FindMate = () => {
  const { currentUser } = useAuth();
  const navigate = useNavigate();
  const [allMatches, setAllMatches] = useState([]);
  const [loading, setLoading] = useState(false);
  const [recording, setRecording] = useState(false);
  const [voiceResult, setVoiceResult] = useState(null);
  const [selectedLang, setSelectedLang] = useState('en-IN');
  const [searchText, setSearchText] = useState('');
  const [submittedQuery, setSubmittedQuery] = useState('');
  const [searchSource, setSearchSource] = useState('text');
  const debouncedSearch = useDebounce(searchText, 300);
  const [showFilters, setShowFilters] = useState(false);
  const [filters, setFilters] = useState({
    college: '',
    department: '',
    year: '',
    minRating: 0,
    sortBy: 'relevance',
  });
  const [appliedFilters, setAppliedFilters] = useState({
    college: '',
    department: '',
    year: '',
    minRating: 0,
    sortBy: 'relevance',
  });
  const [pendingFollowUids, setPendingFollowUids] = useState(() => new Set());
  const [pendingChatUids, setPendingChatUids] = useState(() => new Set());
  const [pendingRequestUids, setPendingRequestUids] = useState(() => new Set());
  const [requestedUids, setRequestedUids] = useState(() => new Set());
  const [statusMessage, setStatusMessage] = useState(null);
  const [loadingMore, setLoadingMore] = useState(false);

  const mediaRecorderRef = useRef(null);
  const audioChunksRef = useRef([]);
  const streamRef = useRef(null);
  const recorderFormatRef = useRef({ mimeType: 'audio/webm', extension: 'webm' });
  const isUnmountingRef = useRef(false);
  const statusTimeoutRef = useRef(null);

  const showStatus = (text, tone = 'success') => {
    clearTimeout(statusTimeoutRef.current);
    setStatusMessage({ text, tone });
    statusTimeoutRef.current = setTimeout(() => setStatusMessage(null), 4000);
  };

  const stopMediaTracks = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
  };

  useEffect(() => {
    isUnmountingRef.current = false;
    return () => {
      isUnmountingRef.current = true;
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // Ignore recorder stop errors during unmount
        }
      }
      audioChunksRef.current = [];
      if (statusTimeoutRef.current) clearTimeout(statusTimeoutRef.current);
      stopMediaTracks();
    };
  }, []);

  const currentUid = currentUser?.uid || currentUser?.id;
  const paginationScope = `${currentUid || ''}:${JSON.stringify(appliedFilters)}`;
  const [extraPage, setExtraPage] = useState({ scope: paginationScope, items: [], hasMore: null, offset: null, cursor: null });
  const activeExtraPage = extraPage.scope === paginationScope ? extraPage : { items: [], hasMore: null, offset: null, cursor: null };
  const trimmedDebounced = searchSource === 'text' ? debouncedSearch.trim() : '';
  const trimmedSubmitted = searchSource === 'text' ? submittedQuery.trim() : '';
  const activeSearch =
    trimmedDebounced.length >= 2
      ? trimmedDebounced
      : trimmedSubmitted.length >= 2 && searchText.trim() === trimmedSubmitted
        ? trimmedSubmitted
        : '';

  const { data: matchesResponse, isLoading: matchesLoading } = usePeerMatches(currentUid, appliedFilters);
  const { data: followingResponse } = useFollowing(currentUid);
  const { data: metadataResponse } = useMetadataOptions();
  const { data: searchResponse, isLoading: searchLoading } = useSearchUsers(activeSearch);
  const followUser = useFollowUser();
  const myFollowingUids = new Set((followingResponse?.data || []).map(user => user.uid));
  const globalColleges = metadataResponse?.data?.colleges || metadataResponse?.colleges || [];
  const globalDepartments = metadataResponse?.data?.departments || metadataResponse?.departments || [];
  const isResultsLoading = loading || (activeSearch ? searchLoading : matchesLoading);

  const hasActiveFilters = appliedFilters.college || appliedFilters.department || appliedFilters.year || appliedFilters.minRating > 0 || appliedFilters.sortBy !== 'relevance';

  const initialMatches = useMemo(
    () => (matchesResponse?.data || matchesResponse?.matches || []).map(normalizeMate),
    [matchesResponse],
  );
  const combinedInitialMatches = useMemo(() => {
    if (!activeExtraPage.items.length) return initialMatches;
    const seen = new Set();
    return [...initialMatches, ...activeExtraPage.items].filter((mate) => {
      if (!mate?.uid) return true;
      if (seen.has(mate.uid)) return false;
      seen.add(mate.uid);
      return true;
    });
  }, [initialMatches, activeExtraPage.items]);
  const searchedMatches = (searchResponse?.data || []).map(normalizeMate);
  const sourceMatches = activeSearch ? searchedMatches : (allMatches.length ? allMatches : combinedInitialMatches);
  const hasMoreMatches = !activeSearch && !allMatches.length && Boolean(activeExtraPage.hasMore ?? matchesResponse?.hasMore);

  // Whenever allMatches or appliedFilters change, re-compute displayed matches
  const matches = useMemo(() => {
    let filtered = [...sourceMatches];

    if (appliedFilters.college) {
      filtered = filtered.filter(m => m.college && m.college.toLowerCase() === appliedFilters.college.toLowerCase());
    }
    if (appliedFilters.department) {
      filtered = filtered.filter(m => m.department && m.department.toLowerCase() === appliedFilters.department.toLowerCase());
    }
    if (appliedFilters.year) {
      filtered = filtered.filter(m => String(m.year) === appliedFilters.year);
    }
    if (appliedFilters.minRating > 0) {
      filtered = filtered.filter(m => (m.averageRating || 0) >= appliedFilters.minRating);
    }

    // Sort
    if (appliedFilters.sortBy === 'rating') {
      filtered.sort((a, b) => (b.averageRating || 0) - (a.averageRating || 0));
    } else if (appliedFilters.sortBy === 'name') {
      filtered.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
    }

    return filtered;
  }, [sourceMatches, appliedFilters]);

  const startRecording = async () => {
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
        showStatus('Voice search is not supported in this browser. Please use Chrome, Edge, or Safari 14.1+.', 'error');
        return;
      }
      const recorderFormat = getSupportedRecorderFormat();
      if (!recorderFormat) {
        showStatus('This browser cannot record a supported audio format. Please try Chrome or Edge.', 'error');
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const options = recorderFormat.mimeType ? { mimeType: recorderFormat.mimeType } : undefined;
      const mediaRecorder = new MediaRecorder(stream, options);
      mediaRecorderRef.current = mediaRecorder;
      streamRef.current = stream;
      recorderFormatRef.current = {
        mimeType: mediaRecorder.mimeType || recorderFormat.mimeType || 'audio/webm',
        extension: recorderFormat.extension,
      };
      audioChunksRef.current = [];

      mediaRecorder.ondataavailable = (event) => {
        if (event.data.size > 0) audioChunksRef.current.push(event.data);
      };
      mediaRecorder.onstop = async () => {
        const { mimeType, extension } = recorderFormatRef.current;
        const chunks = audioChunksRef.current;
        audioChunksRef.current = [];
        stopMediaTracks();
        if (isUnmountingRef.current) return;
        const audioBlob = new Blob(chunks, { type: mimeType });
        await handleVoiceSearch(audioBlob, `voice-search.${extension}`);
      };

      mediaRecorder.start();
      setRecording(true);
    } catch (err) {
      console.error('Microphone access denied or error:', err);
      stopMediaTracks();
      if (err.name === 'NotAllowedError' || err.name === 'SecurityError') {
        showStatus('Microphone access is required for voice search. Please allow access in your browser settings.', 'error');
      } else {
        showStatus('Microphone access failed: ' + err.message, 'error');
      }
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && recording) {
      mediaRecorderRef.current.stop();
      setRecording(false);
    }
  };

  const handleVoiceSearch = async (audioBlob, fileName) => {
    try {
      setLoading(true);
      const response = await voiceService.search(audioBlob, selectedLang, fileName);
      const resultData = response.data || response;

      setVoiceResult({
        text: resultData.transcript || '',
        skill: resultData.detectedSkill || '',
        confidence: resultData.confidence || 0,
        language: resultData.language || '',
      });

      const transcript = resultData.transcript || '';
      setSearchSource('voice');
      setSubmittedQuery('');
      setSearchText(transcript);

      if (transcript || resultData.detectedSkill) {
        const normalized = (resultData.matches || []).map(normalizeMate);
        setAllMatches(normalized);
      } else {
        setAllMatches([]);
      }
    } catch (err) {
      console.error('Voice search failed:', err);
      showStatus(err.response?.data?.error || 'Voice search failed. Please try again or use text search.', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleTextSearch = async (e, textParam) => {
    e?.preventDefault();
    const query = (textParam !== undefined ? textParam : searchText).trim();
    try {
      setLoading(true);
      setSearchSource('text');
      if (query.length >= 2) {
        setSubmittedQuery(query);
      } else {
        setAllMatches([]);
        setVoiceResult(null);
        setSubmittedQuery('');
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const handleFollow = async (mateUid) => {
    if (!mateUid || pendingFollowUids.has(mateUid) || myFollowingUids.has(mateUid)) return;
    setPendingFollowUids(prev => new Set(prev).add(mateUid));
    try {
      await followUser.mutateAsync(mateUid);
      showStatus('Successfully followed user!', 'success');
    } catch (err) {
      console.error('Failed to follow', err);
      showStatus(err.response?.data?.error || 'Failed to follow user.', 'error');
    } finally {
      setPendingFollowUids(prev => {
        const next = new Set(prev);
        next.delete(mateUid);
        return next;
      });
    }
  };

  const handleRequestMatch = async (mate) => {
    const mateUid = mate?.uid || mate?.id;
    if (!mateUid || pendingRequestUids.has(mateUid) || requestedUids.has(mateUid)) return;
    setPendingRequestUids(prev => new Set(prev).add(mateUid));
    try {
      const sharedSkill = mate.sharedSkills?.[0] || mate.teaches?.[0] || 'General Study';
      const res = await matchService.sendRequest({ toUid: mateUid, sharedSkill });
      if (res?.success) {
        setRequestedUids(prev => new Set(prev).add(mateUid));
      }
    } catch (err) {
      if (err.response?.status === 409) {
        setRequestedUids(prev => new Set(prev).add(mateUid));
      } else {
        console.error('Failed to send match request', err);
        showStatus(err.response?.data?.error || 'Failed to send match request.', 'error');
      }
    } finally {
      setPendingRequestUids(prev => {
        const next = new Set(prev);
        next.delete(mateUid);
        return next;
      });
    }
  };

  const handleChat = async (mate) => {
    const mateUid = mate?.uid || mate?.id;
    if (!mateUid || pendingChatUids.has(mateUid)) return;
    setPendingChatUids(prev => new Set(prev).add(mateUid));
    try {
      const res = await chatService.getOrCreateThread(mateUid);
      if (res.success && res.matchId) {
        navigate(`/chat/${res.matchId}`, { state: { partner: mate } });
      }
    } catch (err) {
      console.error('Failed to start chat', err);
      showStatus('Failed to start chat.', 'error');
    } finally {
      setPendingChatUids(prev => {
        const next = new Set(prev);
        next.delete(mateUid);
        return next;
      });
    }
  };

  const resetVoiceResults = () => {
    setAllMatches([]);
    setVoiceResult(null);
    if (searchSource === 'voice') {
      setSearchSource('text');
      setSearchText('');
      setSubmittedQuery('');
    }
  };

  const handleApplyFilters = () => {
    setAppliedFilters({ ...filters });
    resetVoiceResults();
    setShowFilters(false);
  };

  const handleClearFilters = () => {
    const cleared = { college: '', department: '', year: '', minRating: 0, sortBy: 'relevance' };
    setFilters(cleared);
    setAppliedFilters(cleared);
    resetVoiceResults();
  };

  const clearFilterChip = (key, value) => {
    setFilters(f => ({ ...f, [key]: value }));
    setAppliedFilters(f => ({ ...f, [key]: value }));
    resetVoiceResults();
  };

  const handleLoadMore = async () => {
    if (!currentUid || loadingMore || !hasMoreMatches) return;
    const nextOffset = activeExtraPage.offset ?? ((Number(matchesResponse?.offset) || 0) + initialMatches.length);
    const cursor = activeExtraPage.cursor ?? matchesResponse?.nextCursor ?? matchesResponse?.cursor ?? null;
    setLoadingMore(true);
    try {
      const res = await matchService.getMatches(currentUid, {
        ...appliedFilters,
        offset: nextOffset,
        ...(cursor ? { cursor } : {}),
      });
      const nextItems = (res?.data || res?.matches || []).map(normalizeMate);
      setExtraPage((prev) => ({
        scope: paginationScope,
        items: prev.scope === paginationScope ? [...prev.items, ...nextItems] : nextItems,
        hasMore: Boolean(res?.hasMore),
        offset: (Number(res?.offset ?? nextOffset) || 0) + nextItems.length,
        cursor: res?.nextCursor ?? res?.cursor ?? null,
      }));
    } catch (err) {
      console.error('Failed to load more matches', err);
      showStatus(err.response?.data?.error || 'Failed to load more matches.', 'error');
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1 md:flex-row md:items-end md:justify-between">
        <div>
        <h1 className="font-headline-lg text-headline-lg text-gray-900 dark:text-on-surface">Find a Mate</h1>
        <p className="font-body-md text-body-md text-gray-600 dark:text-on-surface-variant mt-1">Discover peers who can help you grow.</p>
        </div>
      </header>

      {statusMessage && (
        <div
          role={statusMessage.tone === 'error' ? 'alert' : 'status'}
          className={`flex items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-sm font-medium ${
            statusMessage.tone === 'error'
              ? 'bg-red-50 dark:bg-red-900/20 border-red-200 dark:border-red-800 text-red-700 dark:text-red-300'
              : 'bg-[#DCFD8B]/20 dark:bg-[#DCFD8B]/10 border-[#DCFD8B]/50 text-[#3a4d00] dark:text-[#DCFD8B]'
          }`}
        >
          <span>{statusMessage.text}</span>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            aria-label="Dismiss message"
            className="shrink-0 opacity-70 hover:opacity-100"
          >
            <X size={14} />
          </button>
        </div>
      )}

      <div className="flex flex-col gap-6">
      <section className="bg-white dark:bg-surface-container rounded-2xl p-5 shadow-lg border border-gray-200 dark:border-surface-raised flex flex-col items-center justify-center gap-3 transition-colors">
        <h3 className="font-label-lg text-label-lg text-center text-gray-900 dark:text-on-surface">Describe what you need</h3>

        {/* Language Selector */}
        <div className="flex items-center gap-2">
          <Globe size={14} className="text-gray-500 dark:text-on-surface-variant" />
          <select
            value={selectedLang}
            onChange={(e) => setSelectedLang(e.target.value)}
            className="bg-gray-100 dark:bg-surface-raised border border-gray-200 dark:border-outline-variant rounded-full px-3 py-1 text-xs font-label-md text-gray-700 dark:text-on-surface focus:outline-none focus:border-success-lime"
          >
            {LANGUAGE_OPTIONS.map(lang => (
              <option key={lang.code} value={lang.code}>{lang.label}</option>
            ))}
          </select>
        </div>

        <motion.button
          type="button"
          onClick={recording ? stopRecording : startRecording}
          aria-pressed={recording}
          aria-label={recording ? 'Stop voice recording' : 'Start voice search recording'}
          whileTap={{ scale: 0.92 }}
          animate={recording ? { scale: [1, 1.08, 1], boxShadow: ['0 0 0px rgba(239,68,68,0)', '0 0 28px rgba(239,68,68,0.5)', '0 0 0px rgba(239,68,68,0)'] } : {}}
          transition={recording ? { repeat: Infinity, duration: 1.4 } : {}}
          className={`w-16 h-16 rounded-full flex items-center justify-center transition-colors ${
            recording
              ? 'bg-red-500 text-white shadow-[0_0_30px_rgba(239,68,68,0.4)]'
              : 'bg-success-lime text-green-900 shadow-[0_3px_0_#b3d266] active:translate-y-1 active:shadow-none'
          }`}
        >
          {recording ? <Square size={22} fill="currentColor" /> : <Mic size={26} />}
        </motion.button>

        <p className="font-label-md text-xs text-gray-500 dark:text-on-surface-variant text-center">
          {recording ? "Listening... Tap to stop" : "Tap to speak (e.g. 'I need help with Data Structures')"}
        </p>
        {voiceResult && (
          <div className="w-full rounded-2xl bg-gray-50 dark:bg-surface-raised border border-gray-200 dark:border-outline-variant p-3 text-sm">
            <p className="text-gray-500 dark:text-on-surface-variant">Heard</p>
            <p className="font-semibold text-gray-900 dark:text-on-surface mt-1">{voiceResult.text || voiceResult.skill || 'No transcript returned'}</p>
            {!!voiceResult.skill && <p className="text-green-700 dark:text-success-lime mt-1">Detected: {voiceResult.skill}</p>}
          </div>
        )}
      </section>

      {/* Manual Search + Filter Toggle */}
      <div className="flex flex-col gap-4">
      <form onSubmit={handleTextSearch} className="flex gap-2">
        <div className="relative flex-grow">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" size={20} />
          <input
            type="text"
            value={searchText}
            onChange={(e) => {
              const nextValue = e.target.value;
              setSearchSource('text');
              if (searchSource === 'voice' || nextValue.trim().length < 2) {
                setAllMatches([]);
                setVoiceResult(null);
              }
              if (nextValue.trim().length < 2) setSubmittedQuery('');
              setSearchText(nextValue);
            }}
            placeholder="Search by voice, topic, name, college, or department..."
            className="w-full bg-white dark:bg-surface-container border border-gray-200 dark:border-surface-raised rounded-full py-3 pl-12 pr-4 focus:outline-none focus:border-success-lime text-gray-900 dark:text-on-surface placeholder:text-gray-500"
          />
        </div>
        <button
          type="button"
          onClick={() => setShowFilters(prev => !prev)}
          aria-label={showFilters ? 'Hide filters' : 'Show filters'}
          className={`relative bg-white dark:bg-surface-container border rounded-full p-3 transition-colors ${
            hasActiveFilters
              ? 'border-[#7C3AED] bg-purple-50 dark:bg-purple-900/20'
              : 'border-gray-200 dark:border-surface-raised hover:bg-gray-50 dark:hover:bg-surface-raised'
          }`}
        >
          <SlidersHorizontal size={20} className={hasActiveFilters ? 'text-[#7C3AED]' : 'text-gray-600 dark:text-on-surface'} />
          {hasActiveFilters && (
            <div className="absolute -top-1 -right-1 w-3 h-3 bg-[#7C3AED] rounded-full border-2 border-white dark:border-surface-container" />
          )}
        </button>
      </form>

      {/* Filter Panel */}
      <AnimatePresence>
        {showFilters && (
          <FilterPanel
            filters={filters}
            onChange={setFilters}
            onClear={handleClearFilters}
            onApply={handleApplyFilters}
            allDepartments={globalDepartments}
            allColleges={globalColleges}
          />
        )}
      </AnimatePresence>
      </div>
      </div>

      {/* Active filter chips */}
      {hasActiveFilters && (
        <div className="flex flex-wrap gap-2">
          {appliedFilters.college && (
            <span className="bg-purple-100 dark:bg-purple-900/30 text-purple-700 dark:text-purple-300 text-xs px-3 py-1 rounded-full border border-purple-200 dark:border-purple-700 flex items-center gap-1">
              {appliedFilters.college}
              <X size={12} className="cursor-pointer" onClick={() => clearFilterChip('college', '')} />
            </span>
          )}
          {appliedFilters.department && (
            <span className="bg-cyan-100 dark:bg-cyan-900/30 text-cyan-700 dark:text-cyan-300 text-xs px-3 py-1 rounded-full border border-cyan-200 dark:border-cyan-700 flex items-center gap-1">
              {appliedFilters.department}
              <X size={12} className="cursor-pointer" onClick={() => clearFilterChip('department', '')} />
            </span>
          )}
          {appliedFilters.year && (
            <span className="bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-300 text-xs px-3 py-1 rounded-full border border-green-200 dark:border-green-700 flex items-center gap-1">
              Year {appliedFilters.year}
              <X size={12} className="cursor-pointer" onClick={() => clearFilterChip('year', '')} />
            </span>
          )}
          {appliedFilters.minRating > 0 && (
            <span className="bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 text-xs px-3 py-1 rounded-full border border-amber-200 dark:border-amber-700 flex items-center gap-1">
              <Star size={10} className="fill-current" /> {appliedFilters.minRating}+
              <X size={12} className="cursor-pointer" onClick={() => clearFilterChip('minRating', 0)} />
            </span>
          )}
          {appliedFilters.sortBy !== 'relevance' && (
            <span className="bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300 text-xs px-3 py-1 rounded-full border border-gray-200 dark:border-gray-700 flex items-center gap-1">
              Sort: {SORT_OPTIONS.find(s => s.value === appliedFilters.sortBy)?.label}
              <X size={12} className="cursor-pointer" onClick={() => clearFilterChip('sortBy', 'relevance')} />
            </span>
          )}
        </div>
      )}

      {/* Results List */}
      <section className="flex flex-col gap-4 mb-20">
        <h3 className="font-headline-md text-gray-900 dark:text-on-surface">
          {activeSearch ? `Matches for "${activeSearch}"` : 'Recommended for you'}
          {hasActiveFilters && <span className="text-sm font-normal text-gray-500 ml-2">({matches.length} results)</span>}
        </h3>

        {isResultsLoading ? (
          <div className="flex flex-col items-center justify-center py-10 text-gray-500 dark:text-on-surface-variant">
            <Loader2 size={32} className="animate-spin mb-3 text-success-lime" />
            <span>Finding the perfect matches...</span>
          </div>
        ) : matches.length === 0 ? (
          <div className="text-center py-10 text-gray-500 bg-white dark:bg-surface-container rounded-xl border border-gray-200 dark:border-surface-raised">
            {hasActiveFilters ? 'No matches with these filters. Try adjusting them.' : 'No matches found for this topic.'}
          </div>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {matches.map((mate, i) => (
              <MatchCard
                key={mate.uid || i}
                mate={mate}
                index={i}
                onFollow={handleFollow}
                onChat={handleChat}
                onRequestMatch={handleRequestMatch}
                isFollowed={myFollowingUids.has(mate.uid)}
                isFollowPending={pendingFollowUids.has(mate.uid)}
                isChatPending={pendingChatUids.has(mate.uid)}
                isRequested={requestedUids.has(mate.uid)}
                isRequestPending={pendingRequestUids.has(mate.uid)}
              />
            ))}
          </div>
        )}
        {hasMoreMatches && (
          <div className="flex justify-center pt-2">
            <button
              type="button"
              onClick={handleLoadMore}
              disabled={loadingMore}
              className="inline-flex items-center gap-2 rounded-full border border-gray-200 dark:border-outline-variant bg-white dark:bg-surface-container px-5 py-2.5 text-sm font-semibold text-gray-800 dark:text-on-surface hover:border-[#7C3AED] disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
            >
              {loadingMore && <Loader2 size={16} className="animate-spin" />}
              {loadingMore ? 'Loading...' : 'Load More'}
            </button>
          </div>
        )}
      </section>
    </div>
  );
};

export default FindMate;
