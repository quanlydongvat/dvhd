import React, { useState, useEffect, useMemo, useRef, Suspense, lazy } from 'react';
import Header from './components/Header';
import LeftSidebar from './components/LeftSidebar';
import TableView from './components/TableView';
import SummaryView from './components/SummaryView';
import DesktopAppHeader from './components/DesktopAppHeader';
import MobileBottomNav from './components/MobileBottomNav';
import PWAInstallPrompt from './components/PWAInstallPrompt';
import OfflineSyncManager from './components/OfflineSyncManager';
import WildlifeRoamingOverlay from './components/WildlifeRoamingOverlay';
import { computeLogbookTable } from './utils/calculations';
import {
  loadAppData,
  saveAppData,
  clearAppData,
  resetToDemoData,
  REAL_FACILITIES_DATA,
  EMPTY_FACILITY_INFO,
  loadPackingListData,
  savePackingListData,
  INITIAL_PACKING_LIST_DATA,
  cleanFacilityAddress,
  BLACKLISTED_DELETED_FACILITY_IDS,
} from './utils/storage';
import {
  syncAppDataToCloud,
  loadAppDataFromCloud,
  deleteFacilityFromCloud,
  saveFacilityToCloud,
  savePackingListItemToCloud,
  deletePackingListItemFromCloud,
  loadPackingListFromCloud,
  syncPackingListToCloud,
  subscribeToCloudFacilities,
  subscribeToCloudRequests,
  subscribeToCloudPackingList,
  subscribeToUserReviews,
  saveUserReviewToCloud,
  deleteUserReviewFromCloud,
  DEFAULT_USER_REVIEWS,
} from './firebase';
import { auth, db } from './firebase';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { doc, setDoc, addDoc, updateDoc, deleteDoc, getDoc, collection, getDocs, query, where, writeBatch } from 'firebase/firestore';

import { Search, Volume2, VolumeX } from 'lucide-react';

// LAZY-LOADED VIEWS (Chỉ tải thư viện khi người dùng chuyển tab)
const AnalyticsView = lazy(() => import('./components/AnalyticsView'));
const MapView = lazy(() => import('./components/MapView'));
const PackingListView = lazy(() => import('./components/PackingListView'));
const AdminDashboard = lazy(() => import('./components/AdminDashboard'));
const PrintView = lazy(() => import('./components/PrintView'));

// LAZY-LOADED MODALS (Chỉ tải khi người dùng bấm mở modal)
const FluctuationModal = lazy(() => import('./components/FluctuationModal'));
const PackingListModal = lazy(() => import('./components/PackingListModal'));
const SpeciesModal = lazy(() => import('./components/SpeciesModal'));
const FacilityModal = lazy(() => import('./components/FacilityModal'));
const ExportImportModal = lazy(() => import('./components/ExportImportModal'));
const QRCodeModal = lazy(() => import('./components/QRCodeModal'));
const ExportModal = lazy(() => import('./components/ExportModal'));
const PendingApprovalsModal = lazy(() => import('./components/PendingApprovalsModal'));
const DesktopShortcutsModal = lazy(() => import('./components/DesktopShortcutsModal'));
const UISettingsModal = lazy(() => import('./components/UISettingsModal'));
const Login = lazy(() => import('./components/Login'));
const HomeLandingPage = lazy(() => import('./components/HomeLandingPage'));
const QuickSearchModal = lazy(() => import('./components/QuickSearchModal'));
const BackupReminderBanner = lazy(() => import('./components/BackupReminderBanner'));
const UserReviewsModal = lazy(() => import('./components/UserReviewsModal'));

export const DEFAULT_UI_SETTINGS = {
  theme: 'EMERALD',
  density: 'STANDARD',
  fontSize: 'MEDIUM',
  underlineColNumbers: true,
  defaultMapTile: 'HYBRID',
};

// Loading fallback component gọn gàng
function ViewLoadingFallback({ text = 'Đang tải dữ liệu...' }) {
  return (
    <div className="bg-white rounded-3xl p-10 sm:p-14 border border-slate-200/90 text-center shadow-xs space-y-3 animate-in fade-in duration-200 my-4 max-w-xl mx-auto">
      <div className="w-10 h-10 border-3 border-emerald-600 border-t-transparent rounded-full animate-spin mx-auto" />
      <p className="text-xs font-black text-slate-800 tracking-tight">{text}</p>
      <p className="text-[11px] text-slate-400 font-medium">Đang nạp nhanh thành phần theo yêu cầu...</p>
    </div>
  );
}

// Animated Banner with First-Play Audio (plays bird sound on initial entry, mutes on subsequent loops)
function AnimatedBannerVideo() {
  const videoRef = useRef(null);
  const firstLoopDoneRef = useRef(false);
  const [isMuted, setIsMuted] = useState(false);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    let unlockListenerAttached = false;

    const unlockAudioOnFirstInteraction = () => {
      if (firstLoopDoneRef.current) return;
      const v = videoRef.current;
      if (v) {
        v.muted = false;
        setIsMuted(false);
        v.play().catch(() => {});
      }
      removeUnlockListeners();
    };

    const removeUnlockListeners = () => {
      if (!unlockListenerAttached) return;
      window.removeEventListener('pointerdown', unlockAudioOnFirstInteraction);
      window.removeEventListener('keydown', unlockAudioOnFirstInteraction);
      unlockListenerAttached = false;
    };

    // Try playing with sound on first entry
    video.muted = false;
    video.loop = false;
    const playPromise = video.play();
    if (playPromise !== undefined) {
      playPromise.catch(() => {
        // Browser blocked unmuted autoplay -> fallback to muted so video keeps moving,
        // and unmute immediately on user's first interaction during the first loop
        video.muted = true;
        setIsMuted(true);
        video.play().catch(() => {});
        if (!firstLoopDoneRef.current && !unlockListenerAttached) {
          window.addEventListener('pointerdown', unlockAudioOnFirstInteraction, { once: true });
          window.addEventListener('keydown', unlockAudioOnFirstInteraction, { once: true });
          unlockListenerAttached = true;
        }
      });
    }

    return () => {
      removeUnlockListeners();
    };
  }, []);

  const handleFirstLoopEnded = () => {
    const video = videoRef.current;
    if (!video) return;
    firstLoopDoneRef.current = true;
    video.muted = true;
    video.loop = true;
    setIsMuted(true);
    video.play().catch(() => {});
  };

  const toggleAudio = () => {
    const video = videoRef.current;
    if (!video) return;
    const nextMuted = !isMuted;
    video.muted = nextMuted;
    setIsMuted(nextMuted);
    if (!nextMuted) {
      video.play().catch(() => {});
    }
  };

  return (
    <div className="mb-4 animate-in fade-in slide-in-from-top-4 duration-500 rounded-2xl overflow-hidden border border-emerald-500/30 shadow-lg bg-slate-900 h-[120px] sm:h-[180px] lg:h-[250px] relative group">
      <video
        ref={videoRef}
        autoPlay
        playsInline
        preload="auto"
        poster="./images/banner.jpg"
        onEnded={handleFirstLoopEnded}
        className="w-full h-full object-cover object-center block"
      >
        <source src="./video.banner.mp4?v=2" type="video/mp4" />
        <source src="./banner.mp4" type="video/mp4" />
        <img
          src="./images/banner.jpg"
          alt="Hạt Kiểm lâm khu vực Krông Bông - Banner Quản lý cơ sở nuôi động vật hoang dã"
          className="w-full h-full object-cover object-center block"
        />
      </video>

      {/* Subtle audio toggle button */}
      <button
        type="button"
        onClick={toggleAudio}
        title={isMuted ? 'Bật tiếng chim hót' : 'Tắt âm thanh banner'}
        className="absolute bottom-2.5 right-2.5 z-10 flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-black/50 hover:bg-black/75 text-white/90 backdrop-blur-sm border border-white/15 text-[11px] font-medium transition-all shadow-sm opacity-80 group-hover:opacity-100 cursor-pointer"
      >
        {isMuted ? <VolumeX className="w-3.5 h-3.5 text-slate-300" /> : <Volume2 className="w-3.5 h-3.5 text-emerald-400 animate-pulse" />}
        <span className="hidden sm:inline">{isMuted ? 'Bật tiếng' : 'Đang phát tiếng'}</span>
      </button>
    </div>
  );
}

export default function App() {
  const urlParams = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  const isQrPublicScan = urlParams?.get('facId') || urlParams?.get('facilityId');

  const [currentUser, setCurrentUser] = useState(null);
  const [isAuthChecking, setIsAuthChecking] = useState(true);
  
  const [appState, setAppState] = useState(() => {
    const data = loadAppData();
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const facIdParam = params.get('facId') || params.get('facilityId');
      if (facIdParam && data.facilitiesList) {
        const targetFac = data.facilitiesList.find(f => f.id === facIdParam);
        if (targetFac) {
          return {
            ...data,
            activeFacilityId: targetFac.id,
            facilityInfo: {
              id: targetFac.id,
              facilityName: targetFac.facilityName,
              ownerName: targetFac.ownerName,
              registrationCode: targetFac.registrationCode,
              registrationDate: targetFac.registrationDate,
              commune: targetFac.commune || 'xã Hòa Sơn',
              address: targetFac.address,
              phone: targetFac.phone,
              purposeCode: targetFac.purposeCode,
              note: targetFac.note,
              lat: targetFac.lat || '',
              lng: targetFac.lng || '',
            },
            speciesList: targetFac.speciesList || [],
            activeSpeciesId: targetFac.speciesList?.[0]?.id || null,
          };
        }
      }
    }
    return data;
  });

  const [currentView, setCurrentView] = useState(() => {
    if (typeof window !== 'undefined') {
      const path = window.location.pathname.toLowerCase();
      const params = new URLSearchParams(window.location.search);
      const viewParam = params.get('view')?.toUpperCase();
      if (viewParam && ['HOME', 'SUMMARY', 'LOGBOOK', 'MAP', 'ADMIN_USERS', 'PACKING_LIST'].includes(viewParam)) {
        return viewParam;
      }
      if (path.includes('/bang-ke') || path.includes('/packing-list')) return 'PACKING_LIST';
      if (path.includes('/tong-hop') || path.includes('/summary')) return 'SUMMARY';
      if (path.includes('/so-mau-2') || path.includes('/logbook')) return 'LOGBOOK';
      if (path.includes('/ban-do') || path.includes('/map')) return 'MAP';
      if (path.includes('/quan-tri') || path.includes('/admin')) return 'ADMIN_USERS';
      if (path.includes('/trang-chu') || path.includes('/home')) return 'HOME';
    }
    return isQrPublicScan ? 'LOGBOOK' : 'HOME';
  });
  const [targetFacilityId, setTargetFacilityId] = useState(null);

  // Desktop App UI & Workspace Settings States
  const [density, setDensity] = useState('COMPACT'); // 'COMPACT' | 'SPACIOUS'
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isShortcutsModalOpen, setIsShortcutsModalOpen] = useState(false);

  const [uiSettings, setUiSettings] = useState(() => {
    try {
      const saved = localStorage.getItem('wildlife_ui_settings');
      return saved ? JSON.parse(saved) : DEFAULT_UI_SETTINGS;
    } catch (e) {
      return DEFAULT_UI_SETTINGS;
    }
  });

  const [isUISettingsModalOpen, setIsUISettingsModalOpen] = useState(false);
  const [qrModalFacility, setQrModalFacility] = useState(null);
  const [isQRCodeModalOpen, setIsQRCodeModalOpen] = useState(false);
  const [isQrReadOnlyMode, setIsQrReadOnlyMode] = useState(false);
  const [isLoginModalOpen, setIsLoginModalOpen] = useState(false);

  // Compute Read-Only Status with 100% Reliability
  const isTableViewReadOnly = useMemo(() => {
    // 1. Unauthenticated users are always read-only
    if (!currentUser) return true;

    // 2. Forest Rangers / Admin / Staff ALWAYS have full write/edit permission on ALL facilities!
    if (currentUser.role === 'ADMIN' || currentUser.role === 'STAFF') {
      return false;
    }

    // 3. Facility owners can edit only their assigned facility
    if (currentUser.role === 'FACILITY') {
      const curFacId = appState.activeFacilityId || appState.facilityInfo?.id;
      const userFacId = currentUser.facilityId;
      const assignedIds = currentUser.assignedFacilityIds || [];
      const canEdit = curFacId && (curFacId === userFacId || assignedIds.includes(curFacId));
      return !canEdit;
    }

    return true;
  }, [currentUser, appState.activeFacilityId, appState.facilityInfo?.id]);

  const [pendingRequests, setPendingRequests] = useState([]);
  const [isPendingModalOpen, setIsPendingModalOpen] = useState(false);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [isQuickSearchOpen, setIsQuickSearchOpen] = useState(false);

  const handleOpenQRCode = (facObj) => {
    setQrModalFacility(facObj || appState.facilityInfo);
    setIsQRCodeModalOpen(true);
  };

  // Handler: Select Facility from dropdown or summary table
  const handleSelectFacility = (facId) => {
    setAppState((prev) => {
      const facs = prev.facilitiesList || [];
      const fac = facs.find((f) => f.id === facId);
      if (!fac) return prev;

      return {
        ...prev,
        activeFacilityId: fac.id,
        facilityInfo: {
          id: fac.id,
          facilityName: fac.facilityName,
          ownerName: fac.ownerName,
          registrationCode: fac.registrationCode,
          registrationDate: fac.registrationDate,
          address: fac.address,
          phone: fac.phone,
          purposeCode: fac.purposeCode,
          note: fac.note,
          lat: fac.lat,
          lng: fac.lng,
        },
        speciesList: fac.speciesList || [],
        activeSpeciesId: fac.speciesList?.[0]?.id || null,
      };
    });
  };

  // Handler: Select Active Species Tab
  const handleSelectSpecies = (id) => {
    setAppState((prev) => ({ ...prev, activeSpeciesId: id }));
  };

  useEffect(() => {
    try {
      localStorage.setItem('wildlife_ui_settings', JSON.stringify(uiSettings));
    } catch (e) {}
  }, [uiSettings]);

  // Handle URL parameter for QR Scanning (?facId=xxx or ?facilityId=xxx)
  useEffect(() => {
    if (appState.facilitiesList && appState.facilitiesList.length > 0) {
      const params = new URLSearchParams(window.location.search);
      const facIdParam = params.get('facId') || params.get('facilityId');

      if (facIdParam) {
        const targetFac = appState.facilitiesList.find(f => f.id === facIdParam);
        if (targetFac) {
          handleSelectFacility(facIdParam);
          setCurrentView('LOGBOOK');
        }
      }

      // Automatically reset or set read-only mode based on user authentication and role
      if (currentUser && (currentUser.role === 'ADMIN' || currentUser.role === 'STAFF')) {
        setIsQrReadOnlyMode(false);
      } else if (currentUser && currentUser.role === 'FACILITY') {
        const activeId = facIdParam || appState.activeFacilityId;
        const isOwner = activeId && (activeId === currentUser.facilityId || (currentUser.assignedFacilityIds || []).includes(activeId));
        setIsQrReadOnlyMode(!isOwner);
      } else if (!currentUser) {
        setIsQrReadOnlyMode(true);
      }
    }
  }, [appState.facilitiesList, currentUser]);

  // Synchronize dynamic URL path in browser address bar (e.g. /trang-chu, /tong-hop, /so-mau-2, /ban-do, /quan-tri)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      let path = '/';
      const params = new URLSearchParams(window.location.search);

      if (currentView === 'HOME') {
        path = '/trang-chu';
        params.delete('view');
        params.delete('facId');
        params.delete('facilityId');
      } else if (currentView === 'SUMMARY') {
        path = '/tong-hop';
        params.delete('view');
        params.delete('facId');
        params.delete('facilityId');
      } else if (currentView === 'LOGBOOK') {
        path = '/so-mau-2';
        if (appState.activeFacilityId) {
          params.set('facId', appState.activeFacilityId);
        }
      } else if (currentView === 'MAP') {
        path = '/ban-do';
        params.delete('view');
        params.delete('facId');
        params.delete('facilityId');
      } else if (currentView === 'ADMIN_USERS') {
        path = '/quan-tri';
        params.delete('view');
        params.delete('facId');
        params.delete('facilityId');
      } else if (currentView === 'PACKING_LIST') {
        path = '/bang-ke';
        params.delete('view');
        params.delete('facId');
        params.delete('facilityId');
      }

      if (currentUser && (currentUser.role === 'ADMIN' || currentUser.role === 'STAFF')) {
        params.delete('view');
      } else if (!currentUser && isQrReadOnlyMode) {
        params.set('view', 'readOnly');
      } else {
        params.delete('view');
      }

      const queryString = params.toString() ? `?${params.toString()}` : '';
      const newUrl = `${path}${queryString}`;

      if (window.location.pathname + window.location.search !== newUrl) {
        window.history.pushState({ view: currentView, facId: appState.activeFacilityId }, '', newUrl);
      }
    } catch (e) {
      console.warn("History pushState error:", e);
    }
  }, [currentView, appState.activeFacilityId, isQrReadOnlyMode, currentUser]);

  // Handle Browser Back / Forward Button Navigation
  useEffect(() => {
    const handlePopState = () => {
      const path = window.location.pathname.toLowerCase();
      const params = new URLSearchParams(window.location.search);
      const viewParam = params.get('view')?.toUpperCase();
      const facIdParam = params.get('facId') || params.get('facilityId');

      if (viewParam && ['HOME', 'SUMMARY', 'LOGBOOK', 'MAP', 'ADMIN_USERS', 'PACKING_LIST'].includes(viewParam)) {
        setCurrentView(viewParam);
      } else if (path.includes('/bang-ke') || path.includes('/packing-list')) {
        setCurrentView('PACKING_LIST');
      } else if (path.includes('/tong-hop') || path.includes('/summary')) {
        setCurrentView('SUMMARY');
      } else if (path.includes('/so-mau-2') || path.includes('/logbook')) {
        setCurrentView('LOGBOOK');
      } else if (path.includes('/ban-do') || path.includes('/map')) {
        setCurrentView('MAP');
      } else if (path.includes('/quan-tri') || path.includes('/admin')) {
        setCurrentView('ADMIN_USERS');
      } else if (path.includes('/trang-chu') || path.includes('/home')) {
        setCurrentView('HOME');
      }

      if (facIdParam && appState.facilitiesList) {
        handleSelectFacility(facIdParam);
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [appState.facilitiesList]);

  // Auth Listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (user) {
        try {
          const userDoc = await getDoc(doc(db, 'users', user.uid));
          let role = 'FACILITY';
          let facilityId = null;
          const cleanUsername = user.email ? user.email.split('@')[0] : 'user';

          if (userDoc.exists()) {
            const data = userDoc.data();
            role = data.role || 'FACILITY';
            facilityId = data.facilityId || null;
          } else {
            if (cleanUsername === 'admin') role = 'ADMIN';
            if (cleanUsername === 'dlc-krb') role = 'STAFF';
          }

          setCurrentUser({
            uid: user.uid,
            email: user.email,
            username: cleanUsername,
            role,
            facilityId,
          });
          setIsLoginModalOpen(false);
        } catch (err) {
          console.error("Error fetching user role", err);
        }
      } else {
        setCurrentUser(null);
      }
      setIsAuthChecking(false);
    });
    return () => unsubscribe();
  }, []);

  // Real-time Cloud Firestore Listener for Facilities across all connected computers/devices
  useEffect(() => {
    if (!db) return;

    const unsubscribe = subscribeToCloudFacilities((cloudFacilities) => {
      if (!cloudFacilities || cloudFacilities.length === 0) return;

      const mergedCloudFacilities = cloudFacilities
        .filter(f => !BLACKLISTED_DELETED_FACILITY_IDS.includes(f.id))
        .map((f) => {
          if (f.address) {
            f.address = cleanFacilityAddress(f.address);
          }
          if (!f.facilityName && f.name) f.facilityName = f.name;
          if (!f.name && f.facilityName) f.name = f.facilityName;
          if (!f.ownerName && f.owner) f.ownerName = f.owner;
          if (!f.owner && f.ownerName) f.owner = f.ownerName;
          return f;
        });

      setAppState((prev) => {
        const localFacilities = prev.facilitiesList || [];

        // Real-time Smart Merge: for each facility, combine unique fluctuations additively
        const mergedFromCloud = mergedCloudFacilities.map((cf) => {
          const lf = localFacilities.find((f) => f.id === cf.id);
          if (!lf) return cf;

          const mergedSpecies = (cf.speciesList || []).map((cs) => {
            const ls = (lf.speciesList || []).find((s) => s.id === cs.id);
            if (!ls) return cs;

            const flucMap = new Map();
            // 1. Cloud fluctuations first
            (cs.fluctuations || []).forEach((fluc) => {
              if (fluc && fluc.id) flucMap.set(fluc.id, fluc);
            });
            // 2. Any local-only fluctuations not yet on Cloud
            (ls.fluctuations || []).forEach((fluc) => {
              if (fluc && fluc.id && !flucMap.has(fluc.id)) {
                flucMap.set(fluc.id, fluc);
              }
            });

            const allFlucs = Array.from(flucMap.values()).sort((a, b) => {
              const dateA = new Date(a.date + (a.time ? `T${a.time}` : 'T00:00:00'));
              const dateB = new Date(b.date + (b.time ? `T${b.time}` : 'T00:00:00'));
              if (dateA.getTime() !== dateB.getTime()) {
                return dateA.getTime() - dateB.getTime();
              }
              return (a.createdAt || 0) - (b.createdAt || 0);
            });

            return { ...cs, fluctuations: allFlucs };
          });
          return { ...cf, speciesList: mergedSpecies };
        });

        const cloudIds = new Set(mergedCloudFacilities.map((f) => f.id));
        const localOnly = localFacilities
          .filter((f) => !cloudIds.has(f.id))
          .filter((f) => !BLACKLISTED_DELETED_FACILITY_IDS.includes(f.id));

        const allFacilities = [...mergedFromCloud, ...localOnly];

        const activeFacId = prev.activeFacilityId || allFacilities[0]?.id;
        const activeFac = allFacilities.find((f) => f.id === activeFacId) || allFacilities[0];

        const nextState = {
          ...prev,
          facilitiesList: allFacilities,
          activeFacilityId: activeFacId,
          facilityInfo: activeFac ? {
            id: activeFac.id,
            facilityName: activeFac.facilityName || activeFac.name,
            ownerName: activeFac.ownerName || activeFac.owner,
            registrationCode: activeFac.registrationCode,
            registrationDate: activeFac.registrationDate,
            commune: activeFac.commune || 'xã Hòa Sơn',
            address: activeFac.address,
            phone: activeFac.phone,
            purposeCode: activeFac.purposeCode,
            note: activeFac.note,
            lat: activeFac.lat || '',
            lng: activeFac.lng || '',
          } : prev.facilityInfo,
          speciesList: activeFac?.speciesList || [],
          activeSpeciesId: prev.activeSpeciesId && activeFac?.speciesList?.some(s => s.id === prev.activeSpeciesId)
            ? prev.activeSpeciesId
            : activeFac?.speciesList?.[0]?.id || null,
        };

        saveAppData(nextState);
        return nextState;
      });
    }, (err) => {
      console.warn("[Real-time Facilities Sync Warning]:", err);
    });

    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (currentUser?.role === 'FACILITY') {
      setCurrentView('LOGBOOK');
      if (currentUser.facilityId) {
        handleSelectFacility(currentUser.facilityId);
      }
    }
  }, [currentUser]);

  // Modal visibility states
  const [isFluctuationModalOpen, setIsFluctuationModalOpen] = useState(false);
  const [editingFluctuation, setEditingFluctuation] = useState(null);

  const [isSpeciesModalOpen, setIsSpeciesModalOpen] = useState(false);
  const [editingSpecies, setEditingSpecies] = useState(null);

  const [isFacilityModalOpen, setIsFacilityModalOpen] = useState(false);
  const [editingFacility, setEditingFacility] = useState(null);
  const [isBackupModalOpen, setIsBackupModalOpen] = useState(false);
  const [isPrintViewOpen, setIsPrintViewOpen] = useState(false);

  // Sổ theo dõi xuất bảng kê lâm sản state
  const [packingListData, setPackingListData] = useState(() => loadPackingListData());
  const [isPackingListModalOpen, setIsPackingListModalOpen] = useState(false);
  const [editingPackingListItem, setEditingPackingListItem] = useState(null);

  // Real-time sync packing list from Cloud
  useEffect(() => {
    const unsubscribe = subscribeToCloudPackingList((cloudList) => {
      if (cloudList && cloudList.length > 0) {
        setPackingListData((prev) => {
          if (cloudList.length >= prev.length) {
            savePackingListData(cloudList);
            return cloudList;
          }
          return prev;
        });
      }
    });
    return () => unsubscribe();
  }, []);

  // User Reviews & Star Ratings (1-5 sao và bình luận góp ý của cơ sở nuôi)
  const [reviews, setReviews] = useState(() => {
    try {
      const saved = localStorage.getItem('wildlife_user_reviews');
      return saved ? JSON.parse(saved) : DEFAULT_USER_REVIEWS;
    } catch (e) {
      return DEFAULT_USER_REVIEWS;
    }
  });
  const [isUserReviewModalOpen, setIsUserReviewModalOpen] = useState(false);

  // Real-time Cloud Firestore Listener for user reviews
  useEffect(() => {
    const unsubscribe = subscribeToUserReviews(
      (cloudReviews) => {
        if (cloudReviews && cloudReviews.length > 0) {
          setReviews(cloudReviews);
          try {
            localStorage.setItem('wildlife_user_reviews', JSON.stringify(cloudReviews));
          } catch (e) {}
        }
      },
      (error) => {
        console.warn('Realtime subscribe reviews warning:', error);
      }
    );
    return () => {
      if (typeof unsubscribe === 'function') unsubscribe();
    };
  }, []);

  const handleSaveReview = async (reviewObj) => {
    try {
      const savedReview = await saveUserReviewToCloud(reviewObj);
      setReviews((prev) => {
        const existingIdx = prev.findIndex((r) => r.id === savedReview.id);
        let updated;
        if (existingIdx >= 0) {
          updated = [...prev];
          updated[existingIdx] = savedReview;
        } else {
          updated = [savedReview, ...prev];
        }
        try {
          localStorage.setItem('wildlife_user_reviews', JSON.stringify(updated));
        } catch (e) {}
        return updated;
      });
      return savedReview;
    } catch (err) {
      console.error('Lỗi lưu đánh giá:', err);
      throw err;
    }
  };

  const handleDeleteReview = async (reviewId) => {
    try {
      await deleteUserReviewFromCloud(reviewId);
      setReviews((prev) => {
        const updated = prev.filter((r) => r.id !== reviewId);
        try {
          localStorage.setItem('wildlife_user_reviews', JSON.stringify(updated));
        } catch (e) {}
        return updated;
      });
    } catch (err) {
      console.error('Lỗi xóa đánh giá:', err);
      throw err;
    }
  };

  // Sync state to LocalStorage on local changes (Cloud sync is handled granularly per facility in each action handler)
  useEffect(() => {
    saveAppData(appState);
  }, [appState]);

  // Auto-sync when reconnecting from offline
  const handleOfflineSyncWithCloud = React.useCallback(async () => {
    try {
      if (appState) {
        await syncAppDataToCloud(appState);
      }
      if (packingListData) {
        await syncPackingListToCloud(packingListData);
      }
    } catch (e) {
      console.warn('Auto-sync to cloud failed:', e);
    }
  }, [appState, packingListData]);

  // Load data from Firebase Cloud after authentication
  useEffect(() => {
    if (!currentUser) return;
    let cancelled = false;
    
    loadAppDataFromCloud(currentUser).then((cloudData) => {
      if (cancelled || !cloudData) return;

      const cloudFacilities = cloudData.facilitiesList;
      if (!cloudFacilities || !Array.isArray(cloudFacilities) || cloudFacilities.length === 0) return;

      const localFacilities = appState.facilitiesList || [];

      const mergedCloudFacilities = cloudFacilities.map((f) => {
        if (f.address) {
          f.address = cleanFacilityAddress(f.address);
        }
        return f;
      });

      const cloudMap = new Map(mergedCloudFacilities.map(f => [f.id, f]));
      const localOnlyFacilities = localFacilities
        .filter(f => !cloudMap.has(f.id))
        .filter(f => !BLACKLISTED_DELETED_FACILITY_IDS.includes(f.id));
      if (localOnlyFacilities.length > 0) {
        console.log(`[Sync Guard Auth] Found ${localOnlyFacilities.length} local-only facilities. Persisting to Cloud...`);
        localOnlyFacilities.forEach(f => saveFacilityToCloud(f));
      }

      // Merge species & fluctuations additively by unique ID so none are ever lost
      const mergedFromCloud = mergedCloudFacilities.map(cf => {
        const lf = localFacilities.find(f => f.id === cf.id);
        if (!lf) return cf;

        const mergedSpecies = (cf.speciesList || []).map(cs => {
          const ls = (lf.speciesList || []).find(s => s.id === cs.id);
          if (!ls) return cs;

          const flucMap = new Map();
          (cs.fluctuations || []).forEach(fluc => {
            if (fluc && fluc.id) flucMap.set(fluc.id, fluc);
          });
          (ls.fluctuations || []).forEach(fluc => {
            if (fluc && fluc.id && !flucMap.has(fluc.id)) {
              flucMap.set(fluc.id, fluc);
            }
          });

          const allFlucs = Array.from(flucMap.values()).sort((a, b) => {
            const dateA = new Date(a.date + (a.time ? `T${a.time}` : 'T00:00:00'));
            const dateB = new Date(b.date + (b.time ? `T${b.time}` : 'T00:00:00'));
            if (dateA.getTime() !== dateB.getTime()) {
              return dateA.getTime() - dateB.getTime();
            }
            return (a.createdAt || 0) - (b.createdAt || 0);
          });

          return { ...cs, fluctuations: allFlucs };
        });
        return { ...cf, speciesList: mergedSpecies };
      });

      const allFacilities = [...mergedFromCloud, ...localOnlyFacilities]
        .filter(f => !BLACKLISTED_DELETED_FACILITY_IDS.includes(f.id));

      if (currentUser.role === 'FACILITY' || currentUser.role === 'ADMIN' || currentUser.role === 'STAFF' || allFacilities.length >= localFacilities.length) {
        let activeFacId = currentUser.facilityId || cloudData.activeFacilityId || allFacilities[0]?.id;
        if (!allFacilities.find(f => f.id === activeFacId)) {
           activeFacId = allFacilities[0]?.id;
        }
        
        const activeFac = allFacilities.find((f) => f.id === activeFacId) || allFacilities[0];

        const nextState = {
          facilitiesList: allFacilities,
          activeFacilityId: activeFacId,
          facilityInfo: activeFac ? {
            id: activeFac.id,
            facilityName: activeFac.facilityName,
            ownerName: activeFac.ownerName,
            registrationCode: activeFac.registrationCode,
            registrationDate: activeFac.registrationDate,
            commune: activeFac.commune || 'xã Hòa Sơn',
            address: activeFac.address,
            phone: activeFac.phone,
            purposeCode: activeFac.purposeCode,
            note: activeFac.note,
            lat: activeFac.lat || '',
            lng: activeFac.lng || '',
          } : appState.facilityInfo,
          speciesList: activeFac?.speciesList || [],
          activeSpeciesId: cloudData.activeSpeciesId || activeFac?.speciesList?.[0]?.id || null,
        };

        saveAppData(nextState);
        setAppState(nextState);
      }
    });

    return () => { cancelled = true; };
  }, [currentUser]); 

  const handleLogout = async () => {
    await signOut(auth);
    setCurrentUser(null);
  };

  const { facilitiesList = REAL_FACILITIES_DATA, activeFacilityId, facilityInfo, speciesList = [], activeSpeciesId } = appState;

  // Compute total animals across all 31 facilities
  let grandTotalAnimals = 0;
  facilitiesList.forEach((fac) => {
    fac.speciesList?.forEach((sp) => {
      const b = sp.baseline || {};
      grandTotalAnimals += (Number(b.father) || 0) + (Number(b.mother) || 0) + (Number(b.otherMale) || 0) + (Number(b.otherFemale) || 0) + (Number(b.otherUnknown) || 0);
    });
  });

  // Active species object
  const activeSpecies = speciesList.find((s) => s.id === activeSpeciesId) || speciesList[0] || null;

  // Compute 19-column table rows automatically
  const rows = computeLogbookTable(activeSpecies?.baseline || {}, activeSpecies?.fluctuations || []); 


  // Global Desktop Keyboard Shortcuts Listener
  useEffect(() => {
    const handleKeyDown = (e) => {
      // Ctrl + K hoặc Cmd + K: Mở tìm kiếm nhanh từ bất kỳ đâu
      if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault();
        setIsQuickSearchOpen((prev) => !prev);
        return;
      }

      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;

      // Phím '/' mở tìm kiếm khi không gõ chữ
      if (e.key === '/') {
        e.preventDefault();
        setIsQuickSearchOpen(true);
        return;
      }

      if (e.altKey && (e.key === '1' || e.key === '!')) {
        e.preventDefault();
        setCurrentView('LOGBOOK');
      } else if (e.altKey && (e.key === '2' || e.key === '@')) {
        e.preventDefault();
        setCurrentView('SUMMARY');
      } else if (e.altKey && (e.key === '3' || e.key === '#')) {
        e.preventDefault();
        setCurrentView('HOME');
      } else if (e.altKey && (e.key === '4' || e.key === '$')) {
        e.preventDefault();
        setCurrentView('MAP');
      } else if (e.altKey && (e.key === 'n' || e.key === 'N')) {
        e.preventDefault();
        setEditingFluctuation(null);
        setIsFluctuationModalOpen(true);
      } else if (e.altKey && (e.key === 'e' || e.key === 'E')) {
        e.preventDefault();
        handleExportExcelClick();
      } else if (e.altKey && (e.key === 'p' || e.key === 'P')) {
        e.preventDefault();
        setIsPrintViewOpen(true);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeSpecies, rows, facilityInfo]);

  // Toggle Browser Fullscreen Mode (F11 style)
  const handleToggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
      setIsFullscreen(true);
    } else {
      if (document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
        setIsFullscreen(false);
      }
    }
  };

  // Handler: Clear all data (Xóa trắng)
  const handleClearAllData = () => {
    const cleared = clearAppData();
    setAppState(cleared);
  };

  // Handler: Reset to real/demo data
  const handleResetDemo = () => {
    const demo = resetToDemoData();
    setAppState(demo);
    syncAppDataToCloud(demo);
  };
  // Pending Fluctuation Requests State & Handlers
  const fetchPendingRequests = async () => {
    try {
      const reqsMap = new Map();

      // 1. Fetch from Firestore fluctuation_requests collection
      if (db) {
        try {
          const querySnapshot = await getDocs(collection(db, 'fluctuation_requests'));
          querySnapshot.forEach((docSnap) => {
            const data = docSnap.data();
            if (data.status === 'PENDING') {
              const key = data.fluctuationId || docSnap.id;
              reqsMap.set(key, { id: docSnap.id, ...data });
            }
          });
        } catch (err) {
          console.warn("Error fetching fluctuation_requests:", err);
        }
      }

      // 2. Scan all facilities in facilitiesList for any fluctuation with approvalStatus === 'PENDING'
      (facilitiesList || []).forEach((fac) => {
        (fac.speciesList || []).forEach((sp) => {
          (sp.fluctuations || []).forEach((fluc) => {
            if (fluc.approvalStatus === 'PENDING') {
              const key = fluc.id;
              if (!reqsMap.has(key)) {
                reqsMap.set(key, {
                  id: 'req_' + fluc.id,
                  fluctuationId: fluc.id,
                  facilityId: fac.id,
                  speciesId: sp.id,
                  facilityName: fac.facilityName || fac.name,
                  speciesName: sp.vietnameseName,
                  submittedBy: fac.ownerName || 'Cơ sở',
                  status: 'PENDING',
                  createdAt: fluc.createdAt || Date.now(),
                  incFather: fluc.incFather || 0,
                  incMother: fluc.incMother || 0,
                  incOtherMale: fluc.incOtherMale || 0,
                  incOtherFemale: fluc.incOtherFemale || 0,
                  incOtherUnknown: fluc.incOtherUnknown || 0,
                  decFather: fluc.decFather || 0,
                  decMother: fluc.decMother || 0,
                  decOtherMale: fluc.decOtherMale || 0,
                  decOtherFemale: fluc.decOtherFemale || 0,
                  decOtherUnknown: fluc.decOtherUnknown || 0,
                  date: fluc.date,
                  reason: fluc.reason || fluc.description,
                  note: fluc.note,
                  verifier: fluc.verifier,
                  ...fluc,
                });
              }
            }
          });
        });
      });

      const reqs = Array.from(reqsMap.values());
      reqs.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      setPendingRequests(reqs);
    } catch (err) {
      console.error("Error fetching pending requests:", err);
    }
  };

  useEffect(() => {
    if (currentUser?.role === 'ADMIN' || currentUser?.role === 'STAFF') {
      fetchPendingRequests();
      const unsubscribe = subscribeToCloudRequests(() => {
        fetchPendingRequests();
      });
      return () => unsubscribe();
    }
  }, [currentUser, facilitiesList]);

  // --- APPROVAL WORKFLOW FOR ADMIN ---
  const handleApproveRequest = async (req) => {
    // Merge pending fluctuation into the facility
    const targetFac = facilitiesList.find(f => f.id === req.facilityId);
    if (!targetFac) {
      alert("Không tìm thấy cơ sở này trong dữ liệu.");
      return;
    }
    const targetSpList = targetFac.speciesList || [];
    const targetSp = targetSpList.find(s => s.id === req.speciesId);
    if (!targetSp) {
      alert("Không tìm thấy loài này trong cơ sở.");
      return;
    }

    let found = false;
    const updatedFluctuations = (targetSp.fluctuations || []).map((fluc) => {
      const isMatch = req.fluctuationId ? (fluc.id === req.fluctuationId) : (fluc.id === req.id || (fluc.date === req.date && fluc.reason === req.reason));
      if (isMatch) {
        found = true;
        return { ...fluc, approvalStatus: 'APPROVED' };
      }
      return fluc;
    });

    if (!found) {
      const { id, status, facilityId, speciesId, facilityName, speciesName, submittedBy, ...cleanFormData } = req;
      updatedFluctuations.push({
        id: req.fluctuationId || 'fluc_' + Date.now(),
        ...cleanFormData,
        createdAt: req.createdAt || Date.now(),
        approvalStatus: 'APPROVED',
      });
    }

    const updatedSpeciesList = targetSpList.map((sp) =>
      sp.id === req.speciesId ? { ...sp, fluctuations: updatedFluctuations } : sp
    );

    const updatedFacilitiesList = facilitiesList.map((fac) =>
      fac.id === req.facilityId ? { ...fac, speciesList: updatedSpeciesList } : fac
    );

    setAppState((prev) => ({
      ...prev,
      facilitiesList: updatedFacilitiesList
    }));

    // PERSIST APPROVED FACILITY STATE TO FIREBASE CLOUD IMMEDIATELY!
    const targetApprovedFac = updatedFacilitiesList.find((f) => f.id === req.facilityId);
    if (targetApprovedFac) {
      saveFacilityToCloud(targetApprovedFac);
    }

    if (db) {
      try {
        if (req.id && !req.id.startsWith('req_')) {
          await setDoc(doc(db, 'fluctuation_requests', req.id), { status: 'APPROVED' }, { merge: true });
        }
        if (req.fluctuationId) {
          const q = query(collection(db, 'fluctuation_requests'), where('fluctuationId', '==', req.fluctuationId));
          const snapshot = await getDocs(q);
          snapshot.forEach(async (docSnap) => {
            await setDoc(doc(db, 'fluctuation_requests', docSnap.id), { status: 'APPROVED' }, { merge: true });
          });
        }
      } catch (e) {
        console.warn("Cloud update approval status:", e);
      }
    }
  };

  const handleApprovePending = async (req) => {
    try {
      await handleApproveRequest(req);
      alert(`Đã duyệt thành công biến động của cơ sở ${req.facilityName || ''}!`);
      fetchPendingRequests();
    } catch (err) {
      console.error(err);
      alert("Lỗi khi duyệt yêu cầu: " + err.message);
    }
  };

  const handleRejectRequest = async (req) => {
    const targetFac = facilitiesList.find(f => f.id === req.facilityId);
    if (!targetFac) return;

    const targetSpList = targetFac.speciesList || [];
    const targetSp = targetSpList.find(s => s.id === req.speciesId);
    if (!targetSp) return;

    const updatedFluctuations = (targetSp.fluctuations || []).filter((fluc) => {
      return !(req.fluctuationId ? (fluc.id === req.fluctuationId) : (fluc.id === req.id || (fluc.date === req.date && fluc.reason === req.reason)));
    });

    const updatedSpeciesList = targetSpList.map((sp) =>
      sp.id === req.speciesId ? { ...sp, fluctuations: updatedFluctuations } : sp
    );

    const updatedFacilitiesList = facilitiesList.map((fac) =>
      fac.id === req.facilityId ? { ...fac, speciesList: updatedSpeciesList } : fac
    );

    setAppState((prev) => ({
      ...prev,
      facilitiesList: updatedFacilitiesList
    }));

    // PERSIST REJECTED FACILITY STATE TO FIREBASE CLOUD IMMEDIATELY!
    const targetRejectedFac = updatedFacilitiesList.find((f) => f.id === req.facilityId);
    if (targetRejectedFac) {
      saveFacilityToCloud(targetRejectedFac);
    }

    if (db) {
      try {
        if (req.id && !req.id.startsWith('req_')) {
          await setDoc(doc(db, 'fluctuation_requests', req.id), { status: 'REJECTED' }, { merge: true });
        }
        if (req.fluctuationId) {
          const q = query(collection(db, 'fluctuation_requests'), where('fluctuationId', '==', req.fluctuationId));
          const snapshot = await getDocs(q);
          snapshot.forEach(async (docSnap) => {
            await setDoc(doc(db, 'fluctuation_requests', docSnap.id), { status: 'REJECTED' }, { merge: true });
          });
        }
      } catch (e) {
        console.warn("Cloud update reject status:", e);
      }
    }
  };

  const handleRejectPending = async (req) => {
    if (!window.confirm(`Bạn có chắc chắn muốn TỪ CHỐI yêu cầu biến động của ${req.facilityName || 'cơ sở'}? Biến động này sẽ bị XÓA khỏi sổ ghi chép.`)) return;
    try {
      await handleRejectRequest(req);
      alert("Đã từ chối yêu cầu và xóa biến động khỏi cơ sở.");
      fetchPendingRequests();
    } catch (err) {
      console.error(err);
      alert("Lỗi khi từ chối yêu cầu: " + err.message);
    }
  };

  // Handler: Save Fluctuation (Add or Edit)
  const handleSaveFluctuation = async (formData) => {
    const { targetFacilityId, targetSpeciesId, ...cleanFormData } = formData;

    const targetFacId = targetFacilityId || activeFacilityId;

    const targetFac = facilitiesList.find((f) => f.id === targetFacId) || facilitiesList[0];
    if (!targetFac) return;

    const targetSpList = targetFac.speciesList || [];
    const targetSpId = targetSpeciesId || activeSpeciesId;
    const targetSp = targetSpList.find((s) => s.id === targetSpId) || targetSpList[0];
    if (!targetSp) return;

    let updatedFluctuations = [...(targetSp.fluctuations || [])];
    const isFacilityUser = currentUser && currentUser.role === 'FACILITY';

    if (editingFluctuation) {
      // Edit existing
      updatedFluctuations = updatedFluctuations.map((item) =>
        item.id === editingFluctuation.id 
          ? { 
              ...item, 
              ...cleanFormData,
              approvalStatus: isFacilityUser ? 'PENDING' : (item.approvalStatus || 'APPROVED')
            } 
          : item
      );

      // Sync edited fluctuation request to cloud if facility edited it
      if (isFacilityUser) {
        const requestItem = {
          ...cleanFormData,
          createdAt: Date.now(),
          status: 'PENDING',
          facilityId: targetFacId,
          speciesId: targetSpId,
          facilityName: targetFac.facilityName || targetFac.name,
          speciesName: targetSp.vietnameseName,
          submittedBy: currentUser.username || 'Cơ sở',
          fluctuationId: editingFluctuation.id,
        };
        try {
          const q = query(collection(db, 'fluctuation_requests'), where('fluctuationId', '==', editingFluctuation.id));
          const snapshot = await getDocs(q);
          if (!snapshot.empty) {
            snapshot.forEach(async (docSnap) => {
              await setDoc(doc(db, 'fluctuation_requests', docSnap.id), requestItem, { merge: true });
            });
          } else {
            await addDoc(collection(db, 'fluctuation_requests'), requestItem);
          }
        } catch (err) {
          console.warn("Error syncing edited request to cloud:", err);
        }
      }
    } else {
      // Add new
      const flucId = 'fluc_' + Date.now();
      const newItem = {
        id: flucId,
        ...cleanFormData,
        createdAt: Date.now(),
        approvalStatus: isFacilityUser ? 'PENDING' : 'APPROVED',
      };
      updatedFluctuations.push(newItem);

      if (isFacilityUser) {
        const requestItem = {
          ...cleanFormData,
          createdAt: Date.now(),
          status: 'PENDING',
          facilityId: targetFacId,
          speciesId: targetSpId,
          facilityName: targetFac.facilityName || targetFac.name,
          speciesName: targetSp.vietnameseName,
          submittedBy: currentUser.username || 'Cơ sở',
          fluctuationId: flucId,
        };
        try {
          await addDoc(collection(db, 'fluctuation_requests'), requestItem);
        } catch (err) {
          console.error("Error creating pending request record:", err);
        }
      }
    }

    const updatedSpeciesList = targetSpList.map((sp) =>
      sp.id === targetSp.id ? { ...sp, fluctuations: updatedFluctuations } : sp
    );

    const updatedFacilitiesList = facilitiesList.map((fac) =>
      fac.id === targetFacId ? { ...fac, speciesList: updatedSpeciesList } : fac
    );

    setAppState((prev) => ({
      ...prev,
      facilitiesList: updatedFacilitiesList,
      activeFacilityId: targetFacId,
      facilityInfo: {
        id: targetFac.id,
        facilityName: targetFac.facilityName,
        ownerName: targetFac.ownerName,
        registrationCode: targetFac.registrationCode,
        registrationDate: targetFac.registrationDate,
        commune: targetFac.commune,
        address: targetFac.address,
        phone: targetFac.phone,
        purposeCode: targetFac.purposeCode,
        note: targetFac.note,
        lat: targetFac.lat,
        lng: targetFac.lng,
      },
      speciesList: updatedSpeciesList,
      activeSpeciesId: targetSpId,
    }));

    // PERSIST UPDATED FACILITY TO CLOUD FIRESTORE IMMEDIATELY!
    const targetUpdatedFac = updatedFacilitiesList.find((f) => f.id === targetFacId);
    if (targetUpdatedFac) {
      saveFacilityToCloud(targetUpdatedFac);
    }

    if (isFacilityUser) {
      alert('Đã lưu biến động và hiển thị tức thì trên sổ! Dữ liệu đang chờ Hạt Kiểm Lâm duyệt.');
    } else {
      alert('Đã lưu biến động thành công!');
    }

    setIsFluctuationModalOpen(false);
    setEditingFluctuation(null);
  };

  // Handler: Delete Fluctuation
  const handleDeleteFluctuation = async (rowId) => {
    if (!window.confirm('Bạn có chắc chắn muốn xóa nhật ký biến động này không? Tất cả số liệu phía sau sẽ tự động được tính toán lại!')) {
      return;
    }

    const targetFluc = (activeSpecies.fluctuations || []).find((item) => item.id === rowId);

    // If it is pending, delete it from firestore collection 'fluctuation_requests'
    if (targetFluc && targetFluc.approvalStatus === 'PENDING') {
      try {
        const q = query(collection(db, 'fluctuation_requests'), where('fluctuationId', '==', rowId));
        const snapshot = await getDocs(q);
        snapshot.forEach(async (docSnap) => {
          await deleteDoc(doc(db, 'fluctuation_requests', docSnap.id));
        });
      } catch (err) {
        console.warn("Error deleting pending request from cloud:", err);
      }
    }

    const updatedFluctuations = (activeSpecies.fluctuations || []).filter((item) => item.id !== rowId);

    const updatedSpeciesList = speciesList.map((sp) =>
      sp.id === activeSpecies.id ? { ...sp, fluctuations: updatedFluctuations } : sp
    );

    const updatedFacilitiesList = facilitiesList.map((fac) =>
      fac.id === activeFacilityId ? { ...fac, speciesList: updatedSpeciesList } : fac
    );

    setAppState((prev) => ({
      ...prev,
      facilitiesList: updatedFacilitiesList,
      speciesList: updatedSpeciesList,
    }));

    // PERSIST UPDATED FACILITY TO CLOUD FIRESTORE IMMEDIATELY!
    const targetUpdatedFac = updatedFacilitiesList.find((f) => f.id === activeFacilityId);
    if (targetUpdatedFac) {
      saveFacilityToCloud(targetUpdatedFac);
    }
  };

  // Handler: Save Species (Add new or edit existing & baseline A)
  const handleSaveSpecies = (formData) => {
    const {
      vietnameseName,
      scientificName,
      group,
      citesAppendix,
      purposeCode,
      baselineDate,
      father,
      mother,
      otherMale,
      otherFemale,
      otherUnknown,
      baselineNote,
      verifier,
    } = formData;

    const newBaseline = {
      date: baselineDate,
      father,
      mother,
      otherMale,
      otherFemale,
      otherUnknown,
      note: baselineNote,
      verifier,
    };

    let updatedSpeciesList = [];

    if (editingSpecies) {
      // Edit existing species & baseline
      updatedSpeciesList = speciesList.map((sp) =>
        sp.id === editingSpecies.id
          ? {
              ...sp,
              vietnameseName,
              scientificName,
              group,
              citesAppendix,
              purposeCode,
              baseline: newBaseline,
            }
          : sp
      );

      const updatedFacilitiesList = facilitiesList.map((fac) =>
        fac.id === activeFacilityId ? { ...fac, speciesList: updatedSpeciesList } : fac
      );

      setAppState((prev) => ({
        ...prev,
        facilitiesList: updatedFacilitiesList,
        speciesList: updatedSpeciesList,
      }));

      // PERSIST UPDATED FACILITY TO CLOUD FIRESTORE IMMEDIATELY!
      const targetUpdatedFac = updatedFacilitiesList.find((f) => f.id === activeFacilityId);
      if (targetUpdatedFac) {
        saveFacilityToCloud(targetUpdatedFac);
      }
    } else {
      // Add new species logbook
      const newSpeciesObj = {
        id: 'species_' + Date.now(),
        vietnameseName,
        scientificName,
        group,
        citesAppendix,
        purposeCode,
        baseline: newBaseline,
        fluctuations: [],
      };

      updatedSpeciesList = [...speciesList, newSpeciesObj];

      const updatedFacilitiesList = facilitiesList.map((fac) =>
        fac.id === activeFacilityId ? { ...fac, speciesList: updatedSpeciesList } : fac
      );

      setAppState((prev) => ({
        ...prev,
        facilitiesList: updatedFacilitiesList,
        speciesList: updatedSpeciesList,
        activeSpeciesId: newSpeciesObj.id,
      }));

      // PERSIST UPDATED FACILITY TO CLOUD FIRESTORE IMMEDIATELY!
      const targetUpdatedFac = updatedFacilitiesList.find((f) => f.id === activeFacilityId);
      if (targetUpdatedFac) {
        saveFacilityToCloud(targetUpdatedFac);
      }
    }

    setEditingSpecies(null);
  };

  // Handler: Open Add Facility Modal
  const handleOpenAddFacility = () => {
    setEditingFacility(null);
    setIsFacilityModalOpen(true);
  };

  // Handler: Open Edit Facility Modal
  const handleOpenEditFacility = () => {
    setEditingFacility(facilityInfo);
    setIsFacilityModalOpen(true);
  };

  // Handler: Save Facility Info (Add new or Edit existing)
  const handleSaveFacility = async (formData) => {
    if (formData.address) {
      formData.address = cleanFacilityAddress(formData.address);
    }
    if (editingFacility && editingFacility.id) {
      // Edit existing facility
      const targetFac = facilitiesList.find(f => f.id === editingFacility.id);
      const updatedFacObj = targetFac ? { ...targetFac, ...formData } : { id: editingFacility.id, ...formData };

      const updatedFacilitiesList = facilitiesList.map((fac) =>
        fac.id === editingFacility.id ? updatedFacObj : fac
      );

      const isCurrentActive = activeFacilityId === editingFacility.id;
      const updatedFacilityInfo = isCurrentActive ? { ...facilityInfo, ...formData } : facilityInfo;

      const nextState = {
        ...appState,
        facilitiesList: updatedFacilitiesList,
        facilityInfo: updatedFacilityInfo,
      };

      saveAppData(nextState);
      setAppState(nextState);

      // PERSIST TO CLOUD FIRESTORE IMMEDIATELY!
      await saveFacilityToCloud(updatedFacObj);
      alert(`Đã lưu thay đổi cơ sở "${updatedFacObj.facilityName || updatedFacObj.ownerName}" lên hệ thống đám mây Firebase thành công!`);
    } else {
      // Create new facility
      const newFacilityId = 'fac_' + Date.now();
      const defaultSpeciesList = [
        {
          id: 'sp_' + Date.now() + '_1',
          vietnameseName: formData.initialSpeciesName || 'Cầy vòi Hương',
          scientificName: formData.initialScientificName || 'Paradoxurus hermaphroditus',
          group: formData.initialGroup || 'Động vật rừng nguy cấp, quý, hiếm (Nhóm IIB)',
          citesAppendix: formData.initialCites || 'Phụ lục II CITES',
          purposeCode: formData.purposeCode || 'T',
          baseline: {
            date: formData.registrationDate || new Date().toISOString().split('T')[0],
            father: Number(formData.father) || 0,
            mother: Number(formData.mother) || 0,
            otherMale: Number(formData.otherMale) || 0,
            otherFemale: Number(formData.otherFemale) || 0,
            otherUnknown: Number(formData.otherUnknown) || 0,
            note: 'Hiện trạng đăng ký ban đầu',
            verifier: 'Hạt Kiểm lâm khu vực Krông Bông',
          },
          fluctuations: [],
        },
      ];

      const newFacilityObj = {
        id: newFacilityId,
        facilityName: formData.facilityName || 'Cơ sở nuôi mới',
        ownerName: formData.ownerName || 'Chủ cơ sở',
        registrationCode: formData.registrationCode || 'Chưa có mã số',
        registrationDate: formData.registrationDate || new Date().toISOString().split('T')[0],
        commune: formData.commune || 'xã Hòa Sơn',
        address: formData.address || '',
        phone: formData.phone || '',
        purposeCode: formData.purposeCode || 'T',
        note: formData.note || '',
        lat: formData.lat || '',
        lng: formData.lng || '',
        speciesList: defaultSpeciesList,
      };

      const updatedFacilitiesList = [newFacilityObj, ...facilitiesList];

      const nextState = {
        ...appState,
        facilitiesList: updatedFacilitiesList,
        activeFacilityId: newFacilityId,
        facilityInfo: newFacilityObj,
        speciesList: defaultSpeciesList,
        activeSpeciesId: defaultSpeciesList[0].id,
      };

      saveAppData(nextState);
      setAppState(nextState);

      // PERSIST NEW FACILITY TO CLOUD FIRESTORE IMMEDIATELY!
      await saveFacilityToCloud(newFacilityObj);
      alert(`Đã tạo và lưu cơ sở "${newFacilityObj.facilityName || newFacilityObj.ownerName}" lên hệ thống đám mây Firebase thành công!`);
    }
    setEditingFacility(null);
  };

  const handleDeleteFacility = async (facilityId) => {
    try {
      // 1. Delete the facility document from Firestore
      await deleteFacilityFromCloud(facilityId);

      // 2. Delete any users associated with this facility from Firestore 'users' collection
      const userSnapshot = await getDocs(query(collection(db, "users"), where("facilityId", "==", facilityId)));
      const batch = writeBatch(db);
      userSnapshot.forEach((userDoc) => {
        batch.delete(userDoc.ref);
      });
      await batch.commit();

      // 3. Update local state
      const updatedFacilitiesList = facilitiesList.filter(f => f.id !== facilityId);
      let nextActiveId = activeFacilityId;
      let nextFacilityInfo = facilityInfo;
      let nextSpeciesList = speciesList;
      let nextActiveSpeciesId = activeSpeciesId;

      if (activeFacilityId === facilityId) {
        const fallbackFac = updatedFacilitiesList[0];
        nextActiveId = fallbackFac ? fallbackFac.id : '';
        nextFacilityInfo = fallbackFac ? {
          id: fallbackFac.id,
          facilityName: fallbackFac.facilityName,
          ownerName: fallbackFac.ownerName,
          registrationCode: fallbackFac.registrationCode,
          registrationDate: fallbackFac.registrationDate,
          commune: fallbackFac.commune || 'xã Hòa Sơn',
          address: fallbackFac.address,
          phone: fallbackFac.phone,
          purposeCode: fallbackFac.purposeCode,
          note: fallbackFac.note,
          lat: fallbackFac.lat || '',
          lng: fallbackFac.lng || '',
        } : null;
        nextSpeciesList = fallbackFac?.speciesList || [];
        nextActiveSpeciesId = fallbackFac?.speciesList?.[0]?.id || null;
      }

      const nextState = {
        ...appState,
        facilitiesList: updatedFacilitiesList,
        activeFacilityId: nextActiveId,
        facilityInfo: nextFacilityInfo,
        speciesList: nextSpeciesList,
        activeSpeciesId: nextActiveSpeciesId
      };
      saveAppData(nextState);
      setAppState(nextState);

      alert("✅ Đã xóa cơ sở nuôi và các tài khoản liên kết thành công!");
    } catch (err) {
      console.error("Lỗi khi xóa cơ sở:", err);
      alert("Lỗi khi xóa cơ sở: " + err.message);
    }
  };

  // Handler: Import Data (JSON or Excel)
  const handleImportData = (parsedData) => {
    const rawFacilities = parsedData.facilitiesList || (parsedData.speciesList ? [
      {
        id: 'fac_custom_' + Date.now(),
        facilityName: parsedData.facilityInfo?.facilityName || 'Cơ sở nuôi mới',
        ownerName: parsedData.facilityInfo?.ownerName || 'Chủ cơ sở',
        registrationCode: parsedData.facilityInfo?.registrationCode || '',
        address: parsedData.facilityInfo?.address || '',
        phone: parsedData.facilityInfo?.phone || '',
        purposeCode: parsedData.facilityInfo?.purposeCode || 'T',
        speciesList: parsedData.speciesList || [],
      }
    ] : []);

    const facilities = rawFacilities.filter(f => !BLACKLISTED_DELETED_FACILITY_IDS.includes(f.id));

    const activeFac = facilities[0];

    setAppState({
      facilitiesList: facilities,
      activeFacilityId: activeFac?.id || null,
      facilityInfo: activeFac ? {
        id: activeFac.id,
        facilityName: activeFac.facilityName,
        ownerName: activeFac.ownerName,
        registrationCode: activeFac.registrationCode,
        address: activeFac.address,
        phone: activeFac.phone,
        purposeCode: activeFac.purposeCode,
      } : { ...EMPTY_FACILITY_INFO },
      speciesList: activeFac?.speciesList || [],
      activeSpeciesId: activeFac?.speciesList?.[0]?.id || null,
    });

    // SYNC IMPORTED FACILITIES TO FIREBASE CLOUD IMMEDIATELY!
    if (facilities.length > 0) {
      syncAppDataToCloud({ facilitiesList: facilities });
    }
  };

  // Packing List Next Auto Numbering
  const nextDefaultStt = packingListData.length > 0 
    ? Math.max(...packingListData.map(d => Number(d.stt) || 0)) + 1 
    : 1;
  const nextDefaultSoVaoSo = `${String(nextDefaultStt).padStart(2, '0')}/2026/14`;

  // Handler: Save Packing List Item
  const handleSavePackingListItem = async (item) => {
    let updated;
    const exists = packingListData.some((i) => i.id === item.id);
    if (exists) {
      updated = packingListData.map((i) => (i.id === item.id ? item : i));
    } else {
      const newItem = {
        ...item,
        id: item.id || `BKLs-${Date.now()}`,
      };
      updated = [newItem, ...packingListData];
      item = newItem;
    }
    setPackingListData(updated);
    savePackingListData(updated);
    await savePackingListItemToCloud(item);
    setIsPackingListModalOpen(false);
    setEditingPackingListItem(null);
  };

  // Handler: Delete Packing List Item
  const handleDeletePackingListItem = async (id) => {
    const updated = packingListData.filter((i) => i.id !== id);
    setPackingListData(updated);
    savePackingListData(updated);
    await deletePackingListItemFromCloud(id);
  };

  // Export Excel
  const handleExportExcelClick = async () => {
    if (currentUser?.role === 'ADMIN' || currentUser?.role === 'STAFF') {
      // Admin và Cán bộ (dlc-krb) có quyền mở modal xuất báo cáo tổng hợp mẫu (Toàn khu vực / 5 Xã)
      setIsExportModalOpen(true);
    } else {
      // Cơ sở nuôi chỉ xuất Sổ Mẫu số 10 của chính cơ sở đó
      const { exportFacilityLogbook } = await import('./utils/exportExcel');
      const userFac =
        facilitiesList.find(
          (f) => (currentUser?.assignedFacilityIds || []).includes(f.id) || f.ownerName === currentUser?.username
        ) ||
        facilitiesList.find((f) => f.id === activeFacilityId) ||
        facilitiesList[0];

      if (userFac) {
        exportFacilityLogbook(userFac);
      } else {
        alert('Không tìm thấy dữ liệu cơ sở nuôi của bạn.');
      }
    }
  };

  const handleExportExecute = async (selectedCommune) => {
    const { exportDistrictReport } = await import('./utils/exportExcel');
    await exportDistrictReport(facilitiesList, selectedCommune);
  };

  if (isAuthChecking) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-center">
          <div className="w-12 h-12 border-4 border-emerald-500 border-t-transparent rounded-full animate-spin mx-auto mb-4"></div>
          <p className="text-slate-600 font-medium animate-pulse">Đang kiểm tra hệ thống...</p>
        </div>
      </div>
    );
  }

  // Render Dedicated Ultra-Compact Public QR Logbook View when NOT logged in
  if (!currentUser) {
    if (!isQrPublicScan) {
      return (
        <Suspense fallback={<ViewLoadingFallback text="Đang khởi động hệ thống..." />}>
          <HomeLandingPage onLoginSuccess={setCurrentUser} />
        </Suspense>
      );
    }

    return (
      <div className="min-h-screen bg-slate-50 text-slate-800 flex flex-col font-sans antialiased selection:bg-emerald-500 selection:text-white">
        {/* Ultra-compact Public QR Header */}
        <header 
          style={{ paddingTop: 'max(env(safe-area-inset-top, 0px), 8px)' }}
          className="bg-gradient-to-r from-emerald-950 via-teal-900 to-slate-900 text-white px-3 sm:px-6 py-2.5 sm:py-3 shadow-md border-b border-emerald-700/40 sticky top-0 z-30 sm:!pt-3"
        >
          <div className="max-w-[1720px] mx-auto flex items-center justify-between gap-3">
            {/* Facility Title & Address Info */}
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 bg-white p-1 rounded-xl border border-emerald-400/40 shadow-inner flex items-center justify-center flex-shrink-0">
                <img
                  src="./images/logo.jpg"
                  alt="Logo Kiểm Lâm"
                  className="w-full h-full object-contain rounded-lg"
                  onError={(e) => { e.target.style.display = 'none'; }}
                />
              </div>
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-2">
                  <h1 className="text-xs sm:text-base font-black text-white truncate">
                    {facilityInfo?.facilityName || 'Cơ sở nuôi ĐVHD'}
                  </h1>
                  {facilityInfo?.registrationCode && (
                    <span className="hidden sm:inline-block text-[10px] bg-amber-400 text-slate-950 font-black px-2 py-0.5 rounded font-mono">
                      {facilityInfo.registrationCode}
                    </span>
                  )}
                </div>
                <p className="text-[11px] sm:text-xs text-emerald-200 truncate">
                  📍 {facilityInfo?.address} {facilityInfo?.commune ? `(${facilityInfo.commune})` : ''} • Chủ CS: <strong>{facilityInfo?.ownerName || '---'}</strong>
                </p>
              </div>
            </div>

            {/* Right: Login Button */}
            <button
              onClick={() => setIsLoginModalOpen(true)}
              className="flex items-center gap-1.5 bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-500 hover:to-amber-600 text-slate-950 px-3.5 py-2 rounded-xl text-xs font-black shadow-md transition-all active:scale-95 cursor-pointer flex-shrink-0"
              title="Đăng nhập tài khoản để khai báo biến động tăng giảm đàn"
            >
              <span>🔐 Đăng nhập</span>
            </button>
          </div>
        </header>

        {/* Main Logbook Table Area */}
        <main className="flex-1 max-w-[1720px] w-full mx-auto px-2 sm:px-6 py-3">
          <TableView
            rows={rows}
            species={activeSpecies}
            speciesList={speciesList}
            onSelectSpecies={handleSelectSpecies}
            facilityInfo={facilityInfo}
            facilitiesList={facilitiesList}
            activeFacilityId={activeFacilityId}
            onSelectFacility={handleSelectFacility}
            onOpenPrintView={() => setIsPrintViewOpen(true)}
            onOpenQRCode={handleOpenQRCode}
            currentUser={currentUser}
            isReadOnly={true}
            onOpenLogin={() => setIsLoginModalOpen(true)}
          />
        </main>

        {/* Login Modal Popup */}
        {isLoginModalOpen && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md">
            <div className="max-w-md w-full">
              <Suspense fallback={<ViewLoadingFallback text="Đang mở khung đăng nhập..." />}>
                <Login
                  onLoginSuccess={setCurrentUser}
                  onCancel={() => setIsLoginModalOpen(false)}
                />
              </Suspense>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 flex flex-col font-sans antialiased selection:bg-emerald-500 selection:text-white pb-16 lg:pb-0">
      {/* <DesktopAppHeader
        onToggleFullscreen={handleToggleFullscreen}
        isFullscreen={isFullscreen}
        density={density}
        onChangeDensity={setDensity}
        onOpenShortcutsModal={() => setIsShortcutsModalOpen(true)}
        onOpenUISettings={() => setIsUISettingsModalOpen(true)}
      /> */}

      {/* Main Flex Wrapper with Fixed Left Sidebar + Main Workspace */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-0">
        {/* Left Sidebar Column (Desktop Vertical Tools Menu) */}
        <div className="hidden lg:block">
          <LeftSidebar
            currentView={currentView}
            onChangeView={setCurrentView}
            facilitiesCount={facilitiesList.length}
            packingListCount={packingListData.length}
            facilitiesList={facilitiesList}
            onSelectFacility={handleSelectFacility}
            onOpenAddFluctuation={() => {
              setEditingFluctuation(null);
              setIsFluctuationModalOpen(true);
            }}
            onOpenAddFacility={handleOpenAddFacility}
            onOpenAddPackingList={() => {
              setEditingPackingListItem(null);
              setIsPackingListModalOpen(true);
            }}
            onExportExcel={handleExportExcelClick}
            onOpenPrintView={() => setIsPrintViewOpen(true)}
            onOpenBackupModal={currentUser?.role === 'ADMIN' ? () => setIsBackupModalOpen(true) : undefined}
            onOpenUISettings={() => setIsUISettingsModalOpen(true)}
            activeSpecies={activeSpecies}
            currentUser={currentUser}
            onOpenLogin={() => setIsLoginModalOpen(true)}
            onLogout={handleLogout}
            reviews={reviews}
            onOpenReviewModal={() => setIsUserReviewModalOpen(true)}
          />
        </div>

        {/* Right Main Workspace Column */}
        <div className="flex-1 flex flex-col min-w-0">
          {/* Top Header Bar */}
          <Header
            facilitiesList={facilitiesList}
            activeFacilityId={activeFacilityId}
            onSelectFacility={handleSelectFacility}
            facilityInfo={facilityInfo}
            speciesList={speciesList}
            activeSpecies={activeSpecies}
            onSelectSpecies={handleSelectSpecies}
            onOpenAddSpecies={() => {
              setEditingSpecies(null);
              setIsSpeciesModalOpen(true);
            }}
            onOpenEditSpecies={() => {
              setEditingSpecies(activeSpecies);
              setIsSpeciesModalOpen(true);
            }}
            onOpenAddFacility={handleOpenAddFacility}
            onOpenEditFacility={handleOpenEditFacility}
            onExportExcel={handleExportExcelClick}
            onOpenPrintView={() => setIsPrintViewOpen(true)}
            onOpenBackupModal={currentUser?.role === 'ADMIN' ? () => setIsBackupModalOpen(true) : undefined}
            onOpenUISettings={() => setIsUISettingsModalOpen(true)}
            currentView={currentView}
            onChangeView={setCurrentView}
            currentUser={currentUser}
            pendingRequestsCount={pendingRequests.length}
            onOpenPendingModal={() => setIsPendingModalOpen(true)}
            onLogout={handleLogout}
            isQrPublicScan={!!isQrPublicScan}
            onOpenLogin={() => setIsLoginModalOpen(true)}
            onOpenQuickSearch={() => setIsQuickSearchOpen(true)}
          />

            {/* Main Content Area */}
            <main className="flex-1 max-w-[1720px] w-full mx-auto px-4 sm:px-6 lg:px-8 py-5">
              {/* Show Animated Video Banner ONLY on Home view (120px mobile / 180px tablet / 250px desktop) */}
              {currentView === 'HOME' && <AnimatedBannerVideo />}

              {currentView === 'ADMIN_USERS' && currentUser?.role === 'ADMIN' ? (
                <Suspense fallback={<ViewLoadingFallback text="Đang nạp Bảng Quản trị Hệ thống..." />}>
                  <AdminDashboard facilitiesList={facilitiesList} onApproveRequest={handleApproveRequest} onDeleteFacility={handleDeleteFacility} />
                </Suspense>
              ) : currentView === 'HOME' ? (
                <Suspense fallback={<ViewLoadingFallback text="Đang nạp Biểu đồ Thống kê Tăng trưởng..." />}>
                  <AnalyticsView facilitiesList={facilitiesList} />
                </Suspense>
              ) : currentView === 'SUMMARY' ? (
                <SummaryView
                  currentUser={currentUser}
                  facilitiesList={facilitiesList}
                  activeFacilityId={activeFacilityId}
                  onSelectFacility={(facId) => {
                    handleSelectFacility(facId);
                    setCurrentView('LOGBOOK');
                  }}
                  onOpenAddFacility={handleOpenAddFacility}
                  onOpenMapFacility={(facId) => {
                    setTargetFacilityId(facId);
                    setCurrentView('MAP');
                  }}
                  onOpenQRCode={handleOpenQRCode}
                  onDeleteFacility={handleDeleteFacility}
                />
              ) : currentView === 'PACKING_LIST' ? (
                <Suspense fallback={<ViewLoadingFallback text="Đang nạp Sổ theo dõi xác nhận Bảng kê Lâm sản..." />}>
                  <PackingListView
                    packingListData={packingListData}
                    onOpenAdd={() => {
                      setEditingPackingListItem(null);
                      setIsPackingListModalOpen(true);
                    }}
                    onOpenEdit={(item) => {
                      setEditingPackingListItem(item);
                      setIsPackingListModalOpen(true);
                    }}
                    onDelete={handleDeletePackingListItem}
                    facilitiesList={facilitiesList}
                    currentUser={currentUser}
                  />
                </Suspense>
              ) : currentView === 'MAP' ? (
                <Suspense fallback={<ViewLoadingFallback text="Đang tải Bản đồ Vệ tinh GIS & Tọa độ cơ sở..." />}>
                  <MapView
                    facilitiesList={facilitiesList}
                    activeFacilityId={activeFacilityId}
                    targetFacilityId={targetFacilityId}
                    onSelectFacility={(facId) => {
                      handleSelectFacility(facId);
                      setCurrentView('LOGBOOK');
                    }}
                    onUpdateFacilityCoords={(facId, newLat, newLng) => {
                      const targetFac = facilitiesList.find(f => f.id === facId);
                      const updatedFac = targetFac ? { ...targetFac, lat: newLat, lng: newLng } : null;

                      const updatedFacilitiesList = facilitiesList.map((fac) =>
                        fac.id === facId ? { ...fac, lat: newLat, lng: newLng } : fac
                      );
                      setAppState((prev) => ({
                        ...prev,
                        facilitiesList: updatedFacilitiesList,
                        facilityInfo:
                          prev.facilityInfo?.id === facId
                            ? { ...prev.facilityInfo, lat: newLat, lng: newLng }
                            : prev.facilityInfo,
                      }));

                      // PERSIST GPS COORDINATES TO CLOUD FIRESTORE IMMEDIATELY!
                      if (updatedFac) {
                        saveFacilityToCloud(updatedFac);
                      }
                    }}
                  />
                </Suspense>
              ) : (!currentUser && !isQrPublicScan) ? (
              <div className="bg-white border border-slate-200 rounded-3xl p-6 sm:p-12 text-center space-y-6 max-w-2xl mx-auto my-8 shadow-xl animate-in fade-in duration-300">
                <div className="w-16 h-16 bg-emerald-100 text-emerald-700 border border-emerald-300 rounded-2xl flex items-center justify-center mx-auto shadow-md">
                  <span className="text-3xl">📱</span>
                </div>
                <div className="space-y-2">
                  <h3 className="text-lg sm:text-2xl font-black text-slate-900 tracking-tight">
                    HẠT KIỂM LÂM KHU VỰC KRÔNG BÔNG
                  </h3>
                  <p className="text-xs sm:text-sm font-bold text-emerald-800">
                    Ứng dụng Quản lý & Sổ theo dõi Động vật hoang dã điện tử (Sổ Mẫu số 10)
                  </p>
                  <p className="text-xs sm:text-sm text-slate-500 max-w-md mx-auto leading-relaxed pt-2">
                    Để xem Sổ Mẫu số 10 chi tiết của một cơ sở nuôi cụ thể, vui lòng <strong>quét mã QR định danh</strong> dán tại cơ sở đó hoặc <strong>Đăng nhập tài khoản</strong> để quản lý.
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-3 pt-3">
                  <button
                    onClick={() => setIsLoginModalOpen(true)}
                    className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white px-6 py-3 rounded-2xl font-extrabold text-xs shadow-lg transition-all hover:scale-105 active:scale-95 cursor-pointer"
                  >
                    <span>🔑 Đăng nhập tài khoản</span>
                  </button>
                  <button
                    onClick={() => setCurrentView('HOME')}
                    className="flex items-center gap-2 bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 px-5 py-3 rounded-2xl font-bold text-xs transition-all cursor-pointer"
                  >
                    <span>🏠 Xem Trang Chủ & Thống kê</span>
                  </button>
                </div>
              </div>
            ) : (
              <TableView
                rows={rows}
                species={activeSpecies}
                speciesList={speciesList}
                onSelectSpecies={handleSelectSpecies}
                facilityInfo={facilityInfo}
                facilitiesList={facilitiesList}
                activeFacilityId={activeFacilityId}
                onSelectFacility={handleSelectFacility}
                onOpenAddFluctuation={() => {
                  if (!currentUser) {
                    setIsLoginModalOpen(true);
                    return;
                  }
                  setEditingFluctuation(null);
                  setIsFluctuationModalOpen(true);
                }}
                onOpenQRCode={handleOpenQRCode}
                onOpenPrintView={() => setIsPrintViewOpen(true)}
                onExportExcel={handleExportExcelClick}
                onOpenMapFacility={(facId) => {
                  setTargetFacilityId(facId || activeFacilityId);
                  setCurrentView('MAP');
                }}
                onEditRow={(row) => {
                  if (!currentUser) {
                    setIsLoginModalOpen(true);
                    return;
                  }
                  const rawFluctuation = activeSpecies?.fluctuations?.find((item) => item.id === row.rowId);
                  if (rawFluctuation) {
                    setEditingFluctuation(rawFluctuation);
                    setIsFluctuationModalOpen(true);
                  }
                }}
                onDeleteRow={handleDeleteFluctuation}
                onEditBaseline={() => {
                  if (!currentUser) {
                    setIsLoginModalOpen(true);
                    return;
                  }
                  setEditingSpecies(activeSpecies);
                  setIsSpeciesModalOpen(true);
                }}
                onOpenAddSpecies={() => {
                  if (!currentUser) {
                    setIsLoginModalOpen(true);
                    return;
                  }
                  setEditingSpecies(null);
                  setIsSpeciesModalOpen(true);
                }}
                onOpenAddFacility={handleOpenAddFacility}
                onOpenEditFacility={handleOpenEditFacility}
                onOpenBackupModal={currentUser?.role === 'ADMIN' ? () => setIsBackupModalOpen(true) : undefined}
                onApprovePending={handleApprovePending}
                onRejectPending={handleRejectPending}
                currentUser={currentUser}
                isReadOnly={isTableViewReadOnly}
                onOpenLogin={() => setIsLoginModalOpen(true)}
              />
            )}
          </main>

          {/* App Footer */}
          <footer className="bg-white border-t border-slate-200/80 py-3 text-center text-xs text-slate-600 no-print shadow-2xs mb-12 lg:mb-0 mt-auto">
            <div className="max-w-7xl mx-auto px-4 space-y-1">
              <p className="text-xs text-emerald-800 font-extrabold">
                © Hạt Kiểm lâm khu vực Krông Bông
              </p>
              <p className="font-semibold text-slate-800 text-xs">
                Ứng dụng sổ theo dõi quản lý động vật hoang dã điện tử - Nuôi sinh sản
              </p>
              <p className="text-[11px] text-slate-500 font-medium">
                Sử dụng và lưu hành trong phạm vi quản lý của đơn vị.
              </p>
            </div>
          </footer>
        </div>
      </div>


      {/* Smart Mobile Bottom Navigation Bar */}
      <MobileBottomNav
        currentView={currentView}
        onChangeView={setCurrentView}
        onOpenAddFluctuation={() => {
          setEditingFluctuation(null);
          setIsFluctuationModalOpen(true);
        }}
        facilityCount={facilitiesList.length}
        currentUser={currentUser}
        onExportExcel={handleExportExcelClick}
      />

      <Suspense fallback={null}>
        {isExportModalOpen && (
          <ExportModal
            onClose={() => setIsExportModalOpen(false)}
            onExport={handleExportExecute}
          />
        )}

        <PendingApprovalsModal
          isOpen={isPendingModalOpen}
          onClose={() => setIsPendingModalOpen(false)}
          pendingRequests={pendingRequests}
          onApprove={handleApprovePending}
          onReject={handleRejectPending}
        />

        {/* Settings Modals */}
        <UISettingsModal
          isOpen={isUISettingsModalOpen}
          onClose={() => setIsUISettingsModalOpen(false)}
          uiSettings={uiSettings}
          onUpdateSettings={setUiSettings}
          onResetSettings={() => setUiSettings(DEFAULT_UI_SETTINGS)}
        />

        <DesktopShortcutsModal
          isOpen={isShortcutsModalOpen}
          onClose={() => setIsShortcutsModalOpen(false)}
        />

        <FluctuationModal
          isOpen={isFluctuationModalOpen}
          onClose={() => setIsFluctuationModalOpen(false)}
          onSave={handleSaveFluctuation}
          editData={editingFluctuation}
          facilitiesList={facilitiesList}
          activeFacilityId={activeFacilityId}
          species={activeSpecies}
          lastRowState={rows[rows.length - 1]}
        />

        <SpeciesModal
          isOpen={isSpeciesModalOpen}
          onClose={() => setIsSpeciesModalOpen(false)}
          onSave={handleSaveSpecies}
          editSpecies={editingSpecies}
        />

        <FacilityModal
          isOpen={isFacilityModalOpen}
          onClose={() => setIsFacilityModalOpen(false)}
          onSave={handleSaveFacility}
          editFacility={editingFacility}
        />

        {currentUser?.role === 'ADMIN' && (
          <ExportImportModal
            isOpen={isBackupModalOpen}
            onClose={() => setIsBackupModalOpen(false)}
            appData={appState}
            onImportData={handleImportData}
            onClearData={handleClearAllData}
            onResetDemoData={handleResetDemo}
          />
        )}

        <PrintView
          isOpen={isPrintViewOpen}
          onClose={() => setIsPrintViewOpen(false)}
          species={activeSpecies}
          rows={rows}
          facilityInfo={facilityInfo}
        />

        <QRCodeModal
          isOpen={isQRCodeModalOpen}
          onClose={() => setIsQRCodeModalOpen(false)}
          facility={qrModalFacility}
        />

        <PackingListModal
          isOpen={isPackingListModalOpen}
          onClose={() => {
            setIsPackingListModalOpen(false);
            setEditingPackingListItem(null);
          }}
          onSave={handleSavePackingListItem}
          editItem={editingPackingListItem}
          facilitiesList={facilitiesList}
          nextDefaultSoVaoSo={nextDefaultSoVaoSo}
          nextDefaultStt={nextDefaultStt}
        />

        <QuickSearchModal
          isOpen={isQuickSearchOpen}
          onClose={() => setIsQuickSearchOpen(false)}
          facilitiesList={facilitiesList}
          packingListData={packingListData}
          onSelectFacility={(facId) => {
            handleSelectFacility(facId);
          }}
          onSelectSpecies={(spId) => {
            handleSelectSpecies(spId);
          }}
          onChangeView={(view) => {
            setCurrentView(view);
          }}
          onOpenAddPackingList={() => {
            setEditingPackingListItem(null);
            setIsPackingListModalOpen(true);
          }}
          onOpenAddFacility={handleOpenAddFacility}
          onOpenAddFluctuation={() => {
            setEditingFluctuation(null);
            setIsFluctuationModalOpen(true);
          }}
          onOpenExportExcel={handleExportExcelClick}
          onOpenUISettings={() => setIsUISettingsModalOpen(true)}
        />

        {currentUser?.role === 'ADMIN' && (
          <BackupReminderBanner
            appData={appState}
            facilitiesList={facilitiesList}
            packingListData={packingListData}
            currentUser={currentUser}
          />
        )}

        <UserReviewsModal
          isOpen={isUserReviewModalOpen}
          onClose={() => setIsUserReviewModalOpen(false)}
          reviews={reviews}
          currentUser={currentUser}
          facilitiesList={facilitiesList}
          onSaveReview={handleSaveReview}
          onDeleteReview={handleDeleteReview}
          onOpenLogin={() => setIsLoginModalOpen(true)}
        />
      </Suspense>

      {/* Floating Quick Search Button for Mobile & Desktop (Ctrl + K) */}
      <button
        type="button"
        onClick={() => setIsQuickSearchOpen(true)}
        className="fixed bottom-20 right-4 lg:bottom-6 lg:right-6 z-40 bg-gradient-to-tr from-emerald-600 via-teal-600 to-emerald-700 hover:from-emerald-700 hover:to-teal-700 text-white p-3 sm:px-4 sm:py-2.5 rounded-full shadow-xl shadow-emerald-950/30 border-2 border-white/80 hover:scale-105 active:scale-95 transition-all cursor-pointer flex items-center gap-2 group"
        title="Tìm kiếm nhanh cơ sở, loài, số bảng kê (Ctrl + K)"
      >
        <Search className="w-5 h-5 stroke-[2.5]" />
        <span className="text-xs font-black hidden sm:inline">Tìm nhanh</span>
        <kbd className="hidden sm:inline-flex items-center text-[10px] font-black font-mono bg-black/20 text-white/95 px-1.5 py-0.5 rounded border border-white/30">
          Ctrl K
        </kbd>
      </button>

      {/* Offline Status & Cloud Auto-Sync Banner */}
      <OfflineSyncManager onSyncWithCloud={handleOfflineSyncWithCloud} />

      {/* PWA Installation Floating Banner */}
      <PWAInstallPrompt />

      {/* Roaming Wildlife Overlay (every 2-3 mins) */}
      <WildlifeRoamingOverlay />
    </div>
  );
}



