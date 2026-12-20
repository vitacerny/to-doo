import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { 
  User,
  onAuthStateChanged, 
  signInWithEmailAndPassword, 
  createUserWithEmailAndPassword, 
  signOut,
  updateProfile,
  signInAnonymously
} from 'firebase/auth';
import { doc, setDoc, getDoc, collection, onSnapshot } from 'firebase/firestore';
import { auth, db } from '../firebase';
import { UserProfile, AccountType, SchoolClassRef } from '../types';
import { applyProfileSchedule, ensureClassTimetable } from '../services/classTimetableService';
import { createFamilyForAdmin, memberEmail, familyNameOf } from '../services/familyService';

interface AuthContextType {
  currentUser: User | null;
  userProfile: UserProfile | null;
  usersList: UserProfile[];
  loading: boolean;
  login: (email: string, pass: string) => Promise<void>;
  register: (email: string, pass: string, name: string, accountType: AccountType) => Promise<void>;
  loginAsGuest: (name: string, accountType: AccountType) => Promise<void>;
  logout: () => Promise<void>;
  /** Uloží třídu a skupiny osobního účtu (rozvrh + suplování) */
  saveSchoolClass: (schoolClass: SchoolClassRef, groups: string[]) => Promise<void>;
  /** Přihlášení člena rodiny (kód rodiny + jméno + heslo od admina) */
  loginAsFamilyMember: (familyCode: string, username: string, pass: string) => Promise<void>;
  /** Osobní účet založí rodinu a stane se jejím adminem (škola i všechna data zůstávají) */
  createFamily: () => Promise<void>;
  /** Uloží drobné údaje vlastního profilu (např. že člen viděl průvodce / novinky) */
  updateMyProfile: (data: Pick<Partial<UserProfile>, 'introSeen' | 'whatsNewSeen' | 'summarySettings' | 'giftsIntroSeen' | 'cookiesIntroSeen' | 'familyDisplayName' | 'schoolRotation' | 'tutoringHolidayMode' | 'holidayDecisions' | 'springBreak' | 'librarySnooze'>) => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [rawUsersList, setUsersList] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);

  // Aktivní rozvrh podle profilu (původní účet = 8.A, nový osobní = zvolená třída)
  useEffect(() => {
    applyProfileSchedule(userProfile);
    if (userProfile?.schoolClass) {
      ensureClassTimetable(userProfile).catch(err => console.warn('Rozvrh třídy se nepodařilo načíst:', err));
    }
  }, [userProfile]);

  // Kdo má rodinný účet a není členem cizí rodiny, je admin své rodiny – rodina se mu založí sama
  const creatingFamily = useRef(false);
  useEffect(() => {
    const p = userProfile;
    if (!p || p.accountType !== 'family' || p.familyId || p.familyRole === 'member' || creatingFamily.current) return;
    if (!currentUser || currentUser.uid !== p.uid) return;
    creatingFamily.current = true;
    createFamilyForAdmin(p)
      .then(code => setUserProfile(prev => (prev?.uid === p.uid ? { ...prev, familyId: code, familyRole: 'admin' } : prev)))
      .catch(err => console.warn('Založení rodiny selhalo:', err))
      .finally(() => { creatingFamily.current = false; });
  }, [userProfile, currentUser]);

  // Seznam účtů (členové projektů, přiřazování úkolů). Čte ho jen přihlášený, proto se načítá
  // až po přihlášení a při každém dalším přihlášení znovu – dřív se načetl jen jednou při otevření
  // appky, a kdo se přihlašoval na přihlašovací obrazovce, měl ho prázdný.
  const authUid = currentUser?.uid;
  useEffect(() => {
    if (!authUid) { setUsersList([]); return; }
    const unsub = onSnapshot(collection(db, 'users'), (snapshot) => {
      const users: UserProfile[] = [];
      snapshot.forEach((doc) => {
        users.push(doc.data() as UserProfile);
      });
      setUsersList(users);
    }, (err) => {
      console.warn("Could not fetch user list (check firestore rules):", err);
    });
    return () => unsub();
  }, [authUid]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setCurrentUser(user);
      if (user) {
        // Fetch or create profile
        try {
          const userRef = doc(db, 'users', user.uid);
          const snap = await getDoc(userRef);
          if (snap.exists()) {
            const profile = snap.data() as UserProfile;
            if (!profile.accountType) {
              // Účty založené před volbou typu (tj. ten původní) jsou osobní
              profile.accountType = 'personal';
              await setDoc(userRef, { accountType: 'personal' }, { merge: true });
            }
            setUserProfile(profile);
            // Člen rodiny: admin vidí, kdo už se do appky přihlásil a kdy ji naposledy otevřel
            if (profile.familyRole === 'member') {
              const now = new Date().toISOString();
              const stale = !profile.lastActiveAt || Date.now() - new Date(profile.lastActiveAt).getTime() > 3600 * 1000;
              if (!profile.firstLoginAt || stale) {
                setDoc(userRef, { uid: user.uid, firstLoginAt: profile.firstLoginAt || now, lastActiveAt: now }, { merge: true })
                  .catch(err => console.warn('Záznam přihlášení se nepodařilo uložit:', err));
              }
            }
          } else {
            // Profil ještě nezapsala registrace (souběh) – typ účtu nepřepisujeme, doplní ho register()
            const newProfile: UserProfile = {
              uid: user.uid,
              email: user.email || `${user.uid.slice(0, 5)}@guest.local`,
              displayName: user.displayName || 'Uživatel',
            };
            await setDoc(userRef, newProfile, { merge: true });
            setUserProfile(prev => (prev?.uid === user.uid ? prev : newProfile));
          }
        } catch (e) {
          console.error("Error loading user profile:", e);
          setUserProfile({
            uid: user.uid,
            email: user.email || 'guest@local',
            displayName: user.displayName || 'Uživatel'
          });
        }
      } else {
        setUserProfile(null);
      }
      setLoading(false);
    });

    return () => unsubscribe();
  }, []);

  const login = async (email: string, pass: string) => {
    await signInWithEmailAndPassword(auth, email, pass);
  };

  const register = async (email: string, pass: string, name: string, accountType: AccountType) => {
    const res = await createUserWithEmailAndPassword(auth, email, pass);
    await updateProfile(res.user, { displayName: name });
    const profile: UserProfile = {
      uid: res.user.uid,
      email: email,
      displayName: name,
      accountType,
      // nový osobní účet si třídu zvolí v záložce Škola
      ...(accountType === 'personal' ? { schoolClass: null } : {}),
    };
    await setDoc(doc(db, 'users', res.user.uid), profile, { merge: true });
    setUserProfile(profile);
  };

  const loginAsGuest = async (name: string, accountType: AccountType) => {
    const res = await signInAnonymously(auth);
    await updateProfile(res.user, { displayName: name });
    const profile: UserProfile = {
      uid: res.user.uid,
      email: `${name.toLowerCase().replace(/\s+/g, '')}@guest.local`,
      displayName: name,
      accountType,
      ...(accountType === 'personal' ? { schoolClass: null } : {}),
    };
    await setDoc(doc(db, 'users', res.user.uid), profile, { merge: true });
    setUserProfile(profile);
  };

  const logout = async () => {
    await signOut(auth);
  };

  const loginAsFamilyMember = async (familyCode: string, username: string, pass: string) => {
    try {
      await signInWithEmailAndPassword(auth, memberEmail(familyCode, username), pass);
    } catch (err: any) {
      const code = err?.code || '';
      if (code === 'auth/invalid-credential' || code === 'auth/user-not-found' || code === 'auth/wrong-password' || code === 'auth/invalid-email') {
        throw new Error('Špatný kód rodiny, jméno nebo heslo. Správné údaje vám řekne admin rodiny.');
      }
      throw err;
    }
  };

  const createFamily = async () => {
    if (!userProfile || userProfile.familyId) return;
    const code = await createFamilyForAdmin(userProfile);
    setUserProfile(prev => (prev?.uid === userProfile.uid ? { ...prev, familyId: code, familyRole: 'admin' } : prev));
  };

  const saveSchoolClass = async (schoolClass: SchoolClassRef, groups: string[]) => {
    if (!currentUser || !userProfile) return;
    await setDoc(doc(db, 'users', currentUser.uid), { schoolClass, schoolGroups: groups }, { merge: true });
    setUserProfile({ ...userProfile, schoolClass, schoolGroups: groups });
  };

  const updateMyProfile = async (data: Pick<Partial<UserProfile>, 'introSeen' | 'whatsNewSeen' | 'summarySettings' | 'giftsIntroSeen' | 'cookiesIntroSeen' | 'familyDisplayName' | 'schoolRotation' | 'tutoringHolidayMode' | 'holidayDecisions' | 'springBreak' | 'librarySnooze'>) => {
    if (!currentUser || !userProfile) return;
    setUserProfile({ ...userProfile, ...data });
    await setDoc(doc(db, 'users', currentUser.uid), { uid: currentUser.uid, ...data }, { merge: true });
  };

  // Lidé ze stejné rodiny se zobrazují pod svým jménem v rodině (např. domácí forma jména)
  const familyAwareUsers = useMemo(() => rawUsersList.map(u =>
    userProfile?.familyId && u.familyId === userProfile.familyId && u.uid !== userProfile.uid
      ? { ...u, displayName: familyNameOf(u) }
      : u
  ), [rawUsersList, userProfile?.familyId, userProfile?.uid]);

  return (
    <AuthContext.Provider value={{
      currentUser,
      userProfile,
      usersList: familyAwareUsers,
      loading,
      login,
      register,
      loginAsGuest,
      logout,
      saveSchoolClass,
      loginAsFamilyMember,
      createFamily,
      updateMyProfile
    }}>
      {!loading && children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider');
  return context;
};
