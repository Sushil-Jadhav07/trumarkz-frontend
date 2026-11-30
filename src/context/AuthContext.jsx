import React, { createContext, useContext, useState, useCallback, useEffect, useRef } from 'react';
import { authAPI, tokenHelpers } from '@/services/api';
import { normalizeDhiwayDetails } from '@/utils/dhiway';
import { industryProfileFields } from '@/utils/industry';
import { leadsToProduction } from '@/utils/stagingEnv';
import { pushNotifications } from '@/services/pushNotifications';

const AuthContext = createContext(null);

const ROLE_MAP = {
  organization: 'organization',
  individual: 'individual',
  'super-admin': 'super_admin',
};

const SUPER_ADMIN_EMAIL = import.meta.env.VITE_SUPER_ADMIN_EMAIL || 'superadmin@trumarkz.com';

const getErrorMessage = (err, fallback) => {
  const detail = err.response?.data?.detail;
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail)) {
    return detail.map((item) => item?.msg || item?.message).filter(Boolean).join('. ') || fallback;
  }
  if (detail && typeof detail === 'object') {
    return detail.message || detail.error || fallback;
  }
  return err.response?.data?.message || fallback;
};

const normalizeUserType = (value, fallback = 'organization') => {
  const normalized = String(value || '').trim().toLowerCase().replace(/_/g, '-');
  if (normalized === 'individual') return 'individual';
  if (normalized === 'organization') return 'organization';
  if (normalized === 'super-admin' || normalized === 'superadmin') return 'super-admin';
  return fallback;
};

const getRoleFromLoginType = (value, fallback = 'organization') => {
  const apiRole = String(value || '').trim().toLowerCase();
  return Object.entries(ROLE_MAP).find(([, mapped]) => mapped === apiRole)?.[0] || normalizeUserType(value, fallback);
};

const getPendingGoogleUserType = () =>
  normalizeUserType(sessionStorage.getItem('trumarkz_google_user_type'), 'organization');

const buildSuperAdminUser = (email = SUPER_ADMIN_EMAIL) => ({
  id: 'super-admin',
  name: 'Super Admin',
  email,
  phoneNumber: '',
  organization: 'TruMarkZ',
  userType: 'super-admin',
  role: 'super-admin',
  onboardingCompleted: true,
  emailVerified: true,
  isActive: true,
});

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const userRef = useRef(user);
  userRef.current = user;
  const [role, setRole] = useState('organization');
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [loading, setLoading] = useState(true);

  const buildUser = useCallback((data, fallbackUserType = 'organization') => {
    const userType = getRoleFromLoginType(data.login_type || data.user_type, fallbackUserType);
    return {
      id: data.id,
      organizationId: data.organization_id || data.org_id || null,
      // /auth/me returns the org's name under `org_name`, not `organization_name`
      // (confirmed live — other endpoints like /auth/users and
      // /verification/batches do use organization_name, so don't "fix" those).
      name: data.full_name || data.org_name || '',
      email: data.email || '',
      phoneNumber: data.phone_number || '',
      permissionMode: data.permission_mode,
      organization: data.org_name || '',
      userType,
      role: userType,
      onboardingCompleted: data.onboarding_completed,
      emailVerified: data.email_verified,
      isActive: data.is_active,
      // org_approved no longer gates anything (backend removed it from the
      // authorization flow entirely) — kept only as informational metadata
      // for the superadmin's "Approve" action in the User List.
      orgApproved: !!data.org_approved,
      storagePath: data.storage_path,
      // industry_type plus batch_industry_type / industry_type_status / industry_type_message
      ...industryProfileFields(data),
      gstin: data.gstin,
      gstVerified: !!data.gst_verified,
      businessRegNumber: data.business_reg_number,
      addressLine1: data.address_line1,
      addressLine2: data.address_line2,
      addressLine3: data.address_line3,
      useCases: data.use_cases,
      createdAt: data.created_at,
      serviceType: data.service_type || '',
      // Replaces the old flat human_space_id / product_space_id /
      // warrenty_space_id fields — now a free-form array of typed Dhiway rows.
      dhiwaysDetails: normalizeDhiwayDetails(data.dhiways_details || []),
    };
  }, []);

  const persistAuthData = useCallback((data = {}, fallbackUserType = '') => {
    const userType = getRoleFromLoginType(data.login_type || data.user_type, fallbackUserType);
    tokenHelpers.saveAuthData({
      access_token: data.access_token,
      user_id: data.user_id || data.id,
      user_type: userType || data.user_type,
      email: data.email,
    });
  }, []);

  useEffect(() => {
    const restoreSession = async () => {
      const token = tokenHelpers.get();
      if (!token) { setLoading(false); return; }
      try {
        const { data } = await authAPI.getCurrentUser();
        const builtUser = buildUser(data);
        setUser(builtUser);
        setRole(builtUser.userType);
        setIsAuthenticated(true);
      } catch {
        tokenHelpers.remove();
      } finally {
        setLoading(false);
      }
    };
    restoreSession();
  }, [buildUser]);

  // ── Login ──────────────────────────────────────────────────────────────────
  // Role is no longer selected on the frontend — the backend's user_type on
  // the login response is the single source of truth for where to route.
  const login = useCallback(async (email, password) => {
    try {
      tokenHelpers.remove();

      // API accepts only { email, password } — user_type comes back in the response
      const { data } = await authAPI.login(email.trim(), password);
      const accessToken = data.access_token || data.token;
      if (!accessToken) return { success: false, error: 'Login response did not include an access token.' };

      const returnedType = normalizeUserType(data.user_type, null);
      if (!returnedType) {
        console.error('[Auth] Login succeeded but returned an unrecognized user_type:', data.user_type);
        return { success: false, error: 'Unable to determine your account type. Please contact support.' };
      }

      persistAuthData({ ...data, access_token: accessToken }, returnedType);

      let builtUser;
      try {
        const { data: profile } = await authAPI.getCurrentUser();
        builtUser = buildUser(profile, returnedType);
      } catch {
        // Fallback for super-admin if /me is temporarily unavailable
        if (returnedType === 'super-admin') {
          builtUser = buildSuperAdminUser(email.trim());
        } else {
          throw new Error('Failed to load user profile.');
        }
      }

      setUser(builtUser);
      setRole(builtUser.userType);
      setIsAuthenticated(true);

      return {
        success: true,
        userType: builtUser.userType,
        requiresOnboarding: builtUser.userType === 'organization' && data.requires_onboarding,
      };
    } catch (err) {
      const raw = getErrorMessage(err, 'Login failed. Please check your credentials and try again.');
      const status = err.response?.status;
      const lower = raw.toLowerCase();

      if (status === 403 && (lower.includes('not verified') || lower.includes('verify'))) {
        return { success: false, requiresVerification: true, error: 'Your email is not verified yet. Please enter the OTP sent to your email.' };
      }
      return { success: false, error: raw };
    }
  }, [buildUser, persistAuthData]);

  // ── Register Organization ──────────────────────────────────────────────────
  const registerOrg = useCallback(async (formData) => {
    try {
      const { data } = await authAPI.signupOrganization(formData);
      sessionStorage.setItem('trumarkz_otp_email', data.email || formData.email.trim());
      sessionStorage.setItem('trumarkz_reg_type', 'org');
      return { success: true, email: data.email || formData.email.trim() };
    } catch (err) {
      return { success: false, error: getErrorMessage(err, 'Registration failed. Please try again.') };
    }
  }, []);

  // ── Register Individual ────────────────────────────────────────────────────
  const registerIndividual = useCallback(async (formData) => {
    try {
      const { data } = await authAPI.signupIndividual(formData);
      sessionStorage.setItem('trumarkz_otp_email', data.email || formData.email.trim());
      sessionStorage.setItem('trumarkz_reg_type', 'individual');
      return { success: true, email: data.email || formData.email.trim() };
    } catch (err) {
      return { success: false, error: getErrorMessage(err, 'Registration failed. Please try again.') };
    }
  }, []);

  // ── Verify OTP ─────────────────────────────────────────────────────────────
  const verifyOTP = useCallback(async (email, otpCode) => {
    try {
      const { data } = await authAPI.verifyOTP(email, otpCode);
      return { success: true, message: data.message };
    } catch (err) {
      return { success: false, error: getErrorMessage(err, 'Invalid or expired OTP.') };
    }
  }, []);

  // ── Resend OTP ─────────────────────────────────────────────────────────────
  const resendOTP = useCallback(async (email) => {
    try {
      const { data } = await authAPI.resendOTP(email);
      return { success: true, message: data.message };
    } catch (err) {
      return { success: false, error: getErrorMessage(err, 'Failed to resend OTP.') };
    }
  }, []);

  // ── Complete Onboarding ────────────────────────────────────────────────────
  const completeOnboarding = useCallback(async (formData) => {
    try {
      const { data } = await authAPI.completeOnboarding(formData);
      // Refresh user profile after onboarding
      const { data: profile } = await authAPI.getCurrentUser();
      const builtUser = buildUser(profile);
      setUser(builtUser);
      return { success: true, message: data.message };
    } catch (err) {
      return { success: false, error: getErrorMessage(err, 'Onboarding failed. Please try again.') };
    }
  }, [buildUser]);

  // ── Google Auth ────────────────────────────────────────────────────────────
  const getGoogleAuthUrl = useCallback(async (userType) => {
    try {
      const { data } = await authAPI.getGoogleAuthUrl(userType);
      const authUrl = typeof data === 'string' ? data : data.auth_url || data.url;
      if (!authUrl) return { success: false, error: 'Google auth URL response did not include a redirect URL.' };
      if (import.meta.env.MODE === 'staging' && leadsToProduction(authUrl)) {
        return { success: false, error: 'Google sign-in is set up to return to production. Sign in with email on staging.' };
      }
      return { success: true, authUrl };
    } catch (err) {
      return { success: false, error: getErrorMessage(err, 'Failed to get Google auth URL.') };
    }
  }, []);

  const googleAuth = useCallback(async (token) => {
    try {
      tokenHelpers.remove();
      const pendingUserType = getPendingGoogleUserType();
      const { data } = await authAPI.googleAuth(token, pendingUserType);
      const accessToken = data.access_token;
      if (!accessToken) return { success: false, error: 'Google auth response did not include an access token.' };
      persistAuthData(data);

      let builtUser = {
        id: data.user_id,
        name: data.full_name || data.organization_name || '',
        email: data.email || '',
        userType: data.user_type,
        onboardingCompleted: !data.requires_onboarding,
      };

      try {
        const { data: profile } = await authAPI.getCurrentUser();
        builtUser = buildUser(profile, normalizeUserType(data.user_type, pendingUserType));
      } catch {
        // The Google endpoint already returns enough session data to route the user.
      }

      const userType = normalizeUserType(builtUser.userType || data.user_type, pendingUserType);
      setUser({ ...builtUser, userType: builtUser.userType || userType, role: builtUser.role || userType });
      setRole(userType);
      setIsAuthenticated(true);
      return { success: true, userType, requiresOnboarding: userType === 'organization' && data.requires_onboarding };
    } catch (err) {
      return { success: false, error: getErrorMessage(err, 'Google authentication failed.') };
    }
  }, [buildUser, persistAuthData]);

  const googleAuthMobile = useCallback(async (token, userType) => {
    try {
      tokenHelpers.remove();
      const normalizedUserType = normalizeUserType(userType, getPendingGoogleUserType());
      const { data } = await authAPI.googleAuthMobile(token, normalizedUserType);
      if (!data.access_token) return { success: false, error: 'Google auth response did not include an access token.' };
      persistAuthData(data);
      const userType = normalizeUserType(data.user_type, normalizedUserType);
      setRole(userType);
      setIsAuthenticated(true);
      return { success: true, userType, requiresOnboarding: userType === 'organization' && data.requires_onboarding };
    } catch (err) {
      return { success: false, error: getErrorMessage(err, 'Google authentication failed.') };
    }
  }, [persistAuthData]);

  const completeGoogleSignup = useCallback(async (userType) => {
    try {
      const normalizedUserType = normalizeUserType(userType, getPendingGoogleUserType());
      const { data } = await authAPI.completeGoogleSignup(normalizedUserType);
      if (!data.access_token) return { success: false, error: 'Signup response did not include an access token.' };
      persistAuthData(data);
      const userType = normalizeUserType(data.user_type, normalizedUserType);
      setRole(userType);
      setIsAuthenticated(true);
      return { success: true, userType, requiresOnboarding: userType === 'organization' && data.requires_onboarding };
    } catch (err) {
      return { success: false, error: getErrorMessage(err, 'Failed to complete Google signup.') };
    }
  }, [persistAuthData]);

  const completeOAuthRedirect = useCallback(async (token, fallback = {}) => {
    try {
      if (!token) return { success: false, error: 'OAuth callback did not include a token.' };
      tokenHelpers.save(token);
      if (fallback.userId) localStorage.setItem('user_id', fallback.userId);
      if (fallback.userType) localStorage.setItem('user_type', fallback.userType);
      if (fallback.email) localStorage.setItem('email', fallback.email);

      let userType = normalizeUserType(fallback.userType, getPendingGoogleUserType());
      // Default to requiring onboarding for orgs unless the callback URL
      // explicitly said otherwise (true or false) — this is the safer
      // fallback direction if the fresh /auth/me fetch below also fails,
      // so a brand-new org can't silently land on the dashboard with an
      // incomplete profile just because the redirect omitted the param.
      let requiresOnboarding = fallback.requiresOnboarding ?? (userType === 'organization');
      let builtUser = {
        id: fallback.userId || '',
        name: '',
        email: fallback.email || '',
        userType,
        onboardingCompleted: requiresOnboarding === false,
      };

      try {
        const { data: profile } = await authAPI.getCurrentUser();
        builtUser = buildUser(profile, userType);
        userType = normalizeUserType(profile.user_type, userType);
        requiresOnboarding = userType === 'organization' && !profile.onboarding_completed;
      } catch {
        // The backend callback already returned a valid JWT. Keep the session
        // active even if the profile refresh is temporarily unavailable.
      }

      setUser({ ...builtUser, userType: builtUser.userType || userType, role: builtUser.role || userType });
      setRole(userType);
      setIsAuthenticated(true);

      return {
        success: true,
        userType,
        requiresOnboarding: Boolean(requiresOnboarding),
      };
    } catch (err) {
      tokenHelpers.remove();
      return { success: false, error: getErrorMessage(err, 'Failed to complete Google sign-in.') };
    }
  }, [buildUser]);

  // ── Forgot / Reset Password ────────────────────────────────────────────────
  const forgotPassword = useCallback(async (email) => {
    try {
      const { data } = await authAPI.forgotPassword(email);
      return { success: true, message: data.message };
    } catch (err) {
      return { success: false, error: getErrorMessage(err, 'Request failed. Please try again.') };
    }
  }, []);

  const resetPassword = useCallback(async (email, otpCode, newPassword) => {
    try {
      await authAPI.resetPassword(email, otpCode, newPassword);
      return { success: true };
    } catch (err) {
      return { success: false, error: getErrorMessage(err, 'Reset failed. Please try again.') };
    }
  }, []);

  // ── Logout ─────────────────────────────────────────────────────────────────
  const logout = useCallback(async () => {
    try {
      await pushNotifications.cleanupOnLogout(userRef.current?.id);
    } finally {
      tokenHelpers.remove();
      sessionStorage.clear();
      setUser(null);
      setIsAuthenticated(false);
      setRole('organization');
    }
  }, []);

  const updateUserProfile = useCallback((updates) => {
    setUser((current) => current ? { ...current, ...updates } : current);
  }, []);

  const refreshUser = useCallback(async () => {
    try {
      const { data } = await authAPI.getCurrentUser();
      const builtUser = buildUser(data);
      setUser(builtUser);
      setRole(builtUser.userType);
      return { success: true };
    } catch (err) {
      return { success: false, error: getErrorMessage(err, 'Failed to refresh profile') };
    }
  }, [buildUser]);

  return (
    <AuthContext.Provider value={{
      user, role, isAuthenticated, loading,
      login, logout,
      registerOrg, registerIndividual,
      verifyOTP, resendOTP,
      completeOnboarding,
      getGoogleAuthUrl, googleAuth, googleAuthMobile, completeGoogleSignup, completeOAuthRedirect,
      forgotPassword, resetPassword,
      updateUserProfile,
      refreshUser,
      // Keep legacy for other pages that use register
      register: registerOrg,
    }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
