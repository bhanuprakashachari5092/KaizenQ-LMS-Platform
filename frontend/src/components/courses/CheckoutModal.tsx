import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  X,
  Tag,
  CheckCircle2,
  ShieldCheck,
  CreditCard,
  GraduationCap,
  Sparkles,
  Lock,
  AlertCircle,
  Loader2,
  BookOpen,
} from 'lucide-react';
import { motion } from 'framer-motion';
import { useAuth } from '@/contexts/AuthContext';
import { API_BASE_URL, API_CONFIGURED, ensureJsonResponse } from '@/config/api';
import { courseService } from '@/services/courseService';
import { couponService } from '@/services/couponService';
import { paymentService } from '@/services/paymentService';
import { toast } from 'sonner';

interface CheckoutModalProps {
  isOpen: boolean;
  onClose: () => void;
  courses: { id: string; title: string; price?: number }[];
  totalPrice: number;
  onSuccess?: (courseIds: string[]) => void;
}

interface AppliedCoupon {
  code: string;
  discountPercent: number;
  discountAmount: number;
}

// Helper to load Razorpay Standard Checkout SDK dynamically
const loadRazorpayScript = (): Promise<boolean> => {
  return new Promise((resolve) => {
    if (typeof window !== 'undefined' && (window as any).Razorpay) {
      resolve(true);
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => {
      console.error('[CheckoutModal] Failed to load Razorpay SDK');
      resolve(false);
    };
    document.body.appendChild(script);
  });
};

export const CheckoutModal: React.FC<CheckoutModalProps> = ({
  isOpen,
  onClose,
  courses,
  totalPrice,
  onSuccess,
}) => {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [couponCode, setCouponCode] = useState('');
  const [isApplyingCoupon, setIsApplyingCoupon] = useState(false);
  const [appliedCoupon, setAppliedCoupon] = useState<AppliedCoupon | null>(null);
  const [couponError, setCouponError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [isSuccess, setIsSuccess] = useState(false);
  const [successMessage, setSuccessMessage] = useState('');
  // True briefly after a coupon applies, to pulse the Enroll button.
  const [enrollPulse, setEnrollPulse] = useState(false);
  const busyRef = useRef(false);
  const enrollButtonRef = useRef<HTMLButtonElement | null>(null);
  // Latest typed code, for ignoring stale validation responses.
  const couponCodeRef = useRef('');
  // Last code already validated (auto or manual): never auto-validate it
  // again, so an invalid code can't loop requests. Manual Apply still works.
  const lastAutoValidatedRef = useRef<string | null>(null);
  const inFlightCouponRef = useRef<string | null>(null);
  const couponRequestSeqRef = useRef(0);

  // Reset state when modal opens/closes or courses change
  useEffect(() => {
    if (isOpen) {
      setCouponCode('');
      setIsApplyingCoupon(false);
      setAppliedCoupon(null);
      setCouponError('');
      setIsLoading(false);
      setErrorMessage('');
      setIsSuccess(false);
      setSuccessMessage('');
      setEnrollPulse(false);
      couponCodeRef.current = '';
      lastAutoValidatedRef.current = null;
      inFlightCouponRef.current = null;
      couponRequestSeqRef.current += 1;
      // Preload Razorpay Checkout script
      loadRazorpayScript();
    }
  }, [isOpen, totalPrice]);

  // Pricing calculations
  const rawPrice = Math.max(0, Number(totalPrice) || 0);
  const discountAmount = appliedCoupon ? appliedCoupon.discountAmount : 0;
  const effectivePrice = Math.max(0, rawPrice - discountAmount);
  
  // A course is free if the base price is 0 OR a coupon discounted it to 0
  const isFree = effectivePrice === 0;
  const isDiscountedToFree = rawPrice > 0 && isFree;

  const primaryCourse = courses[0];
  const courseTitle = primaryCourse?.title || 'Selected Course Track';
  const appliedCouponCode = appliedCoupon?.code ?? null;

  // Handle Coupon Application (Authoritative Server Validation).
  // Called by the Apply button / Enter key, and automatically (debounced)
  // while typing. Validation only — it never charges or enrolls by itself;
  // the student still has to click Enroll Now / Enroll Free Now.
  const handleApplyCoupon = async (codeOverride?: string) => {
    const trimmed = (codeOverride ?? couponCode).trim().toUpperCase();
    if (!trimmed) return;
    // Auto-validate and a manual Apply click for the same code = one request.
    if (inFlightCouponRef.current === trimmed) return;
    inFlightCouponRef.current = trimmed;
    lastAutoValidatedRef.current = trimmed;
    const requestSeq = ++couponRequestSeqRef.current;

    setIsApplyingCoupon(true);
    setCouponError('');
    setErrorMessage('');

    try {
      const token = user ? await user.getIdToken().catch(() => undefined) : undefined;
      const result = await couponService.validateCoupon(
        {
          couponCode: trimmed,
          courseId: primaryCourse?.id || '',
          coursePrice: rawPrice,
        },
        token,
        user?.uid
      );

      // Stale guard: code was edited, a newer request started, or the modal
      // reset while this request was in flight — ignore this response.
      if (requestSeq !== couponRequestSeqRef.current) return;
      if (couponCodeRef.current.trim().toUpperCase() !== trimmed) return;

      if (!result.valid) {
        setCouponError(result.message || result.error || 'Invalid or expired coupon code.');
        setAppliedCoupon(null);
        return;
      }

      const discountAmt = typeof result.discountAmount === 'number' ? result.discountAmount : 0;
      const discountPct =
        result.discountType === 'percentage'
          ? (result.discountValue ?? Math.round((discountAmt / (rawPrice || 1)) * 100))
          : Math.round((discountAmt / (rawPrice || 1)) * 100);

      setAppliedCoupon({
        code: trimmed,
        discountPercent: discountPct,
        discountAmount: discountAmt,
      });

      toast.success(`🎉 Coupon "${trimmed}" applied! Saved ₹${discountAmt}`);
    } catch (err: any) {
      if (requestSeq !== couponRequestSeqRef.current) return;
      if (couponCodeRef.current.trim().toUpperCase() !== trimmed) return;
      setCouponError(err.message || 'Failed to validate coupon code.');
      setAppliedCoupon(null);
    } finally {
      if (inFlightCouponRef.current === trimmed) inFlightCouponRef.current = null;
      // Only the latest request controls the spinner.
      if (requestSeq === couponRequestSeqRef.current) setIsApplyingCoupon(false);
    }
  };

  const handleRemoveCoupon = () => {
    couponRequestSeqRef.current += 1; // invalidate any in-flight validation
    inFlightCouponRef.current = null;
    lastAutoValidatedRef.current = null;
    couponCodeRef.current = '';
    setAppliedCoupon(null);
    setCouponCode('');
    setCouponError('');
    setIsApplyingCoupon(false);
    setEnrollPulse(false);
  };

  // Auto-identify the coupon while typing: once the (trimmed, uppercase)
  // code reaches 4+ characters and typing pauses for ~600ms, validate it
  // without needing an Apply click. The same code is never auto-validated
  // twice (lastAutoValidatedRef), and an applied coupon stops this effect,
  // so there is no validation loop. Apply button / Enter still work.
  useEffect(() => {
    if (!isOpen || appliedCouponCode || isLoading) return;
    const normalized = couponCode.trim().toUpperCase();
    if (normalized.length < 4) return;
    if (lastAutoValidatedRef.current === normalized) return;
    const timer = window.setTimeout(() => {
      if (lastAutoValidatedRef.current === normalized) return;
      void handleApplyCoupon(normalized);
    }, 600);
    return () => window.clearTimeout(timer);
    // handleApplyCoupon is intentionally omitted: it is recreated each
    // render and including it would reset the debounce on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [couponCode, isOpen, appliedCouponCode, isLoading]);

  // Coupon just applied: pulse/highlight the Enroll button for a few
  // seconds and, on mobile, scroll it into view inside the modal so the
  // student sees the next step. No auto-enroll / auto-charge.
  useEffect(() => {
    if (!appliedCouponCode) {
      setEnrollPulse(false);
      return;
    }
    setEnrollPulse(true);
    const scrollTimer = window.setTimeout(() => {
      if (window.matchMedia('(max-width: 640px)').matches) {
        const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        enrollButtonRef.current?.scrollIntoView({
          behavior: reduceMotion ? 'auto' : 'smooth',
          block: 'nearest',
        });
      }
    }, 80);
    const pulseTimer = window.setTimeout(() => setEnrollPulse(false), 4000);
    return () => {
      window.clearTimeout(scrollTimer);
      window.clearTimeout(pulseTimer);
    };
  }, [appliedCouponCode]);

  if (!isOpen) return null;

  // Handle Free Enrollment Flow (Direct Firestore enrollment, No Razorpay Order)
  const handleFreeEnrollment = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    try { await handleFreeEnrollmentInner(); } finally { busyRef.current = false; }
  };
  const handleFreeEnrollmentInner = async () => {
    if (!user) {
      toast.warning('Please sign in to confirm your course enrollment.');
      navigate('/auth/login');
      onClose();
      return;
    }

    setIsLoading(true);
    setErrorMessage('');

    try {
      const studentId = user.uid;
      const studentEmail = user.email || '';
      const studentName = user.displayName || user.email?.split('@')[0] || 'Student';
      const courseIds = courses.map((c) => c.id);

      // 1. Directly enroll in client storage + Firestore via courseService
      for (const c of courses) {
        await courseService.enrollCourse(c.id, studentId, {
          email: studentEmail,
          name: studentName,
          courseTitle: c.title,
          accessType: rawPrice > 0 ? 'PAID' : 'FREE',
          amount: effectivePrice,
          couponCode: appliedCoupon?.code,
        });
      }

      // 2. Notify backend endpoint for server-side persistence & confirmation
      try {
        if (API_CONFIGURED) await fetch(`${API_BASE_URL}/payments/enroll-free`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            studentId,
            studentEmail,
            studentName,
            courseIds,
            couponCode: appliedCoupon?.code || (rawPrice === 0 ? 'FREE_TIER' : undefined),
          }),
        });
      } catch (backendErr) {
        console.warn('[CheckoutModal] Backend enroll-free notice:', backendErr);
      }

      setIsSuccess(true);
      setSuccessMessage(`Enrolled successfully in "${courseTitle}"!`);
      toast.success(`🎉 Free enrollment confirmed for "${courseTitle}"!`);

      if (onSuccess) {
        onSuccess(courseIds);
      }

      // Redirect student directly to the enrolled course classroom after a brief success animation
      setTimeout(() => {
        onClose();
        if (courses.length === 1 && primaryCourse?.id) {
          navigate(`/courses/${primaryCourse.id}?mode=learn`);
        } else {
          navigate('/dashboard?enrolled=true');
        }
      }, 1200);
    } catch (err: any) {
      console.error('[CheckoutModal] Free enrollment error:', err);
      setErrorMessage(err.message || 'Failed to complete free enrollment. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  // Handle Paid Razorpay Checkout Flow
  const handleRazorpayCheckout = async () => {
    if (!user) {
      toast.warning('Please sign in to proceed to checkout.');
      navigate('/auth/login');
      onClose();
      return;
    }

    if (effectivePrice <= 0) {
      // Safety guard: If price is 0, switch to free enrollment instead of Razorpay charge attempt
      handleFreeEnrollment();
      return;
    }

    if (busyRef.current) return;
    busyRef.current = true;
    try { await handleRazorpayCheckoutInner(); } finally { busyRef.current = false; }
  };
  const handleRazorpayCheckoutInner = async () => {
    if (!user) return;

    setIsLoading(true);
    setErrorMessage('');

    try {
      const scriptReady = await loadRazorpayScript();
      if (!scriptReady) {
        setErrorMessage('Failed to load Razorpay payment gateway. Please check your network and try again.');
        setIsLoading(false);
        return;
      }

      const studentId = user.uid;
      const studentEmail = user.email || '';
      const studentName = user.displayName || user.email?.split('@')[0] || 'Student';
      const courseIds = courses.map((c) => c.id);

      // Already enrolled? Never charge twice.
      if (courses.every((c) => courseService.isCourseEnrolled(c.id, studentId))) {
        toast.info('You are already enrolled in this course.');
        onClose();
        if (primaryCourse?.id) navigate(`/courses/${primaryCourse.id}?mode=learn`);
        return;
      }

      // No backend deployed: client-side Razorpay checkout (no order_id).
      // NOTE: signature cannot be verified without a server secret, so the
      // payment record is marked client_unverified. Amount comes from the
      // catalog price shown to the student. Add backend verify/webhook later.
      if (!API_CONFIGURED) {
        const keyId = ((import.meta as any).env?.VITE_RAZORPAY_KEY_ID || '').trim();
        if (!keyId || keyId === 'rzp_test_placeholder') {
          setErrorMessage('Payments setup pending: admin must set VITE_RAZORPAY_KEY_ID in Vercel and redeploy. Course access is not charged yet.');
          setIsLoading(false);
          return;
        }
        const options: any = {
          key: keyId,
          amount: Math.round(effectivePrice * 100),
          currency: 'INR',
          name: 'KaizenQ',
          description: `Enrollment: ${courseTitle}`,
          prefill: { name: studentName, email: studentEmail },
          theme: { color: '#0284c7' },
          notes: { courseIds: courseIds.join(','), studentId },
          handler: async (resp: any) => {
            setIsLoading(true);
            try {
              for (const c of courses) {
                await courseService.enrollCourse(c.id, studentId, {
                  email: studentEmail, name: studentName, courseTitle: c.title,
                  accessType: 'PAID', paymentId: resp.razorpay_payment_id,
                  amount: effectivePrice, couponCode: appliedCoupon?.code,
                });
              }
              await paymentService.recordCompletedPayment({
                user_id: studentId, studentName, studentEmail,
                courseId: courseIds.join(','), courseTitle,
                amount: effectivePrice, currency: 'INR', paymentMethod: 'Razorpay',
                orderId: resp.razorpay_order_id || '', paymentId: resp.razorpay_payment_id,
                couponCode: appliedCoupon?.code,
              });
              setIsSuccess(true);
              setSuccessMessage(`Enrolled successfully in "${courseTitle}"!`);
              toast.success(`🎉 Payment done — enrolled in "${courseTitle}"!`);
              onSuccess?.(courseIds);
              setTimeout(() => { onClose(); navigate(courses.length === 1 && primaryCourse?.id ? `/courses/${primaryCourse.id}?mode=learn` : '/dashboard?enrolled=true'); }, 1200);
            } catch (e: any) {
              setErrorMessage(`Payment done but enrollment failed. Contact support with payment ID ${resp.razorpay_payment_id}; do not pay again.`);
            } finally { setIsLoading(false); }
          },
          modal: { ondismiss: () => setIsLoading(false) },
        };
        const rzp = new (window as any).Razorpay(options);
        rzp.on('payment.failed', (r: any) => { setIsLoading(false); setErrorMessage(r.error?.description || 'Payment was unsuccessful. Please try again.'); });
        rzp.open();
        return;
      }

      // 1. Authoritative Server Order Creation (Server computes verified price & coupon)
      const response = await fetch(`${API_BASE_URL}/payments/create-order`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          studentId,
          studentEmail,
          studentName,
          courseIds,
          courseId: primaryCourse?.id,
          couponCode: appliedCoupon?.code,
        }),
      });

      ensureJsonResponse(response, 'Payment API');
      const data = await response.json();

      if (data.alreadyEnrolled) {
        toast.info('You are already enrolled in this course.');
        onClose();
        if (primaryCourse?.id) {
          navigate(`/courses/${primaryCourse.id}?mode=learn`);
        }
        return;
      }

      if (data.freeCourse || data.amount === 0 || data.finalAmount === 0) {
        await handleFreeEnrollment();
        return;
      }

      if (!data.success || (!data.orderId && !data.razorpayOrderId)) {
        setErrorMessage(
          data.message || data.error || 'Payment order could not be created. Please check your network and try again.'
        );
        setIsLoading(false);
        return;
      }

      // 2. Open Razorpay Standard Checkout Modal
      const orderIdForCheckout = data.razorpayOrderId || data.orderId;
      const keyId = (data.keyId || (import.meta as any).env?.VITE_RAZORPAY_KEY_ID || '').trim();
      if (!keyId || keyId === 'rzp_test_placeholder') {
        setErrorMessage('Payment Gateway Key is not configured on the server. Please contact support.');
        setIsLoading(false);
        return;
      }
      const finalAmountInPaise = data.amountInPaise || Math.round((data.amount || effectivePrice) * 100);

      const options = {
        key: keyId,
        amount: finalAmountInPaise,
        currency: data.currency || 'INR',
        name: 'KaizenQ',
        description: `Enrollment: ${courseTitle}`,
        image: 'https://res.cloudinary.com/kggovcsf/image/upload/f_auto,q_auto/v1787058675/Kaizen_Q_Symbol_Logo1.png',
        order_id: orderIdForCheckout,
        prefill: {
          name: studentName,
          email: studentEmail,
        },
        theme: {
          color: '#0284c7',
        },
        handler: async function (paymentResponse: {
          razorpay_payment_id: string;
          razorpay_order_id: string;
          razorpay_signature: string;
        }) {
          setIsLoading(true);
          try {
            // 3. Server-side Cryptographic Signature Verification
            const verifyRes = await fetch(`${API_BASE_URL}/payments/verify`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                orderId: data.orderId,
                razorpay_order_id: paymentResponse.razorpay_order_id,
                razorpay_payment_id: paymentResponse.razorpay_payment_id,
                razorpay_signature: paymentResponse.razorpay_signature,
                studentId,
                studentEmail,
                studentName,
                courseId: primaryCourse?.id,
              }),
            });

            ensureJsonResponse(verifyRes, 'Payment API');
            const verifyData = await verifyRes.json();

            if (verifyData.success) {
              // Direct enroll in client state as well
              for (const c of courses) {
                await courseService.enrollCourse(c.id, studentId, {
                  email: studentEmail,
                  name: studentName,
                  courseTitle: c.title,
                  accessType: 'PAID',
                  paymentId: paymentResponse.razorpay_payment_id,
                  amount: Number(data.amount ?? effectivePrice),
                  couponCode: appliedCoupon?.code,
                });
              }

              void paymentService.recordCompletedPayment({
                user_id: studentId,
                studentName: studentName || 'Student',
                studentEmail: studentEmail || '',
                courseId: courseIds.join(','),
                courseTitle,
                amount: Number(data.amount ?? totalPrice ?? 0),
                currency: 'INR',
                paymentMethod: 'Razorpay',
                orderId: paymentResponse.razorpay_order_id || data.orderId || '',
                paymentId: paymentResponse.razorpay_payment_id || `pay_${Date.now()}`,
                couponCode: appliedCoupon?.code,
              });

              setIsSuccess(true);
              setSuccessMessage(`Enrolled successfully in "${courseTitle}"!`);
              toast.success(`🎉 Payment verified and enrolled in "${courseTitle}"!`);

              if (onSuccess) {
                onSuccess(courseIds);
              }

              setTimeout(() => {
                onClose();
                if (courses.length === 1 && primaryCourse?.id) {
                  navigate(`/courses/${primaryCourse.id}?mode=learn`);
                } else {
                  navigate('/dashboard?enrolled=true');
                }
              }, 1200);
            } else {
              setErrorMessage(
                verifyData.error || verifyData.message || 'Payment verification failed on the server.'
              );
            }
          } catch (verifyErr: any) {
            console.error('[CheckoutModal] Payment verification error:', verifyErr);
            setErrorMessage('Failed to verify payment with server. Please contact support.');
          } finally {
            setIsLoading(false);
          }
        },
        modal: {
          ondismiss: function () {
            setIsLoading(false);
          },
        },
      };

      const razorpayInstance = new (window as any).Razorpay(options);
      razorpayInstance.on('payment.failed', function (failedResponse: any) {
        setIsLoading(false);
        setErrorMessage(failedResponse.error?.description || 'Payment was unsuccessful. Please try again.');
      });

      razorpayInstance.open();
    } catch (err: any) {
      console.error('[CheckoutModal] Razorpay checkout error:', err);
      setErrorMessage('Payment connection failed — please check your internet connection and try again.');
      setIsLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/50 backdrop-blur-md animate-in fade-in duration-200">
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 10 }}
        transition={{ duration: 0.2, ease: 'easeOut' }}
        className="bg-white border border-slate-200 text-slate-900 w-full max-w-md max-h-[92dvh] overflow-y-auto rounded-3xl shadow-2xl overflow-hidden flex flex-col relative"
      >
        {/* ========================================================================= */}
        {/* SUCCESS CONFIRMATION STATE                                               */}
        {/* ========================================================================= */}
        {isSuccess ? (
          <div className="p-8 sm:p-10 text-center space-y-6">
            <div className="w-16 h-16 bg-emerald-50 border border-emerald-200 rounded-2xl flex items-center justify-center mx-auto text-emerald-600 shadow-lg shadow-emerald-500/10">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <div className="space-y-2">
              <h3 className="text-xl font-heading font-extrabold text-slate-900">Enrollment Successful!</h3>
              <p className="text-xs text-slate-600 font-medium max-w-xs mx-auto">
                {successMessage || "You've successfully enrolled. Taking you to your course materials..."}
              </p>
            </div>
            <div className="flex items-center justify-center gap-2 text-xs font-bold text-indigo-600">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Redirecting to Classroom...</span>
            </div>
          </div>
        ) : isFree ? (
          /* ========================================================================= */
          /* 1. FREE ENROLLMENT MODAL (NO RAZORPAY ORDER REQUIRED)                     */
          /* ========================================================================= */
          <>
            {/* Header */}
            <div className="flex justify-between items-center px-5 sm:px-6 py-5 border-b border-slate-200 bg-slate-50">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-600 flex items-center justify-center">
                  <GraduationCap className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-heading font-extrabold text-slate-900">Confirm Enrollment</h2>
                  <p className="text-[10px] text-emerald-600 font-bold uppercase tracking-wider">Free Instant Access</p>
                </div>
              </div>
              <button
                onClick={onClose}
                disabled={isLoading}
                className="p-1.5 rounded-xl hover:bg-slate-100 text-slate-500 hover:text-slate-900 transition-colors cursor-pointer disabled:opacity-50"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Body */}
            <div className="p-5 sm:p-6 space-y-5">
              {/* Course Title Badge Card */}
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
                    <BookOpen className="w-3.5 h-3.5 text-indigo-600" /> Selected Track
                  </span>
                  <span className="text-[10px] font-black text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                    FREE
                  </span>
                </div>
                <h3 className="font-heading font-extrabold text-sm text-slate-900 leading-snug">
                  {courseTitle}
                </h3>
              </div>

              {/* Confirming Copy */}
              <p className="text-xs text-slate-600 leading-relaxed font-medium">
                You're about to enroll in <span className="text-slate-900 font-bold">{courseTitle}</span> for free. You'll get instant, lifetime access to all learning modules and syllabus materials.
              </p>

              {/* Discount Applied Callout (if paid course discounted to 0) */}
              {isDiscountedToFree && appliedCoupon && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2 text-emerald-800 font-semibold">
                    <Sparkles className="w-4 h-4 text-emerald-600" />
                    <span>Coupon <strong>{appliedCoupon.code}</strong> Applied (100% OFF)</span>
                  </div>
                  <button
                    onClick={handleRemoveCoupon}
                    className="text-[11px] text-slate-500 hover:text-rose-600 underline cursor-pointer"
                  >
                    Remove
                  </button>
                </div>
              )}

              {/* Benefits Checklist */}
              <div className="space-y-2 pt-1">
                <div className="flex items-center gap-2 text-[11px] text-slate-600 font-medium">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span>Full access to video lessons & interactive topics</span>
                </div>
                <div className="flex items-center gap-2 text-[11px] text-slate-600 font-medium">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span>Personal progress tracking & verified certificate</span>
                </div>
                <div className="flex items-center gap-2 text-[11px] text-slate-600 font-medium">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span>No credit card or payment required</span>
                </div>
              </div>

              {/* Inline Error Message */}
              {errorMessage && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 flex items-start gap-2.5 text-rose-700 text-xs">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-600 mt-0.5" />
                  <span>{errorMessage}</span>
                </div>
              )}
            </div>

            {/* Footer Actions */}
            <div className="p-5 sm:p-6 pt-2 pb-5 sm:pb-6 border-t border-slate-200 bg-white space-y-3">
              {isDiscountedToFree && appliedCoupon && (
                <div
                  role="status"
                  className="p-3 rounded-xl bg-emerald-50 border border-emerald-300 text-center space-y-0.5"
                >
                  <p className="text-xs font-extrabold text-emerald-800 flex items-center justify-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-emerald-600" />
                    Coupon applied! Enroll Free Now click cheyyi
                  </p>
                  <p className="text-[11px] font-semibold text-emerald-700">
                    {appliedCoupon.code} tho total ₹0 ayyindi — payment avasaram ledu.
                  </p>
                </div>
              )}
              <button
                ref={enrollButtonRef}
                onClick={handleFreeEnrollment}
                disabled={isLoading}
                className={`w-full py-3.5 px-6 rounded-2xl bg-linear-to-r from-blue-600 via-indigo-600 to-cyan-500 hover:from-blue-500 hover:to-cyan-400 text-white font-extrabold text-xs tracking-wide shadow-lg shadow-indigo-600/20 hover:shadow-indigo-600/35 transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${isDiscountedToFree ? 'ring-4 ring-emerald-400/70' : ''} ${enrollPulse ? 'animate-pulse' : ''}`}
              >
                {isLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Confirming Enrollment...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    <span>{isDiscountedToFree ? 'Enroll Free Now' : 'Confirm Enrollment'}</span>
                  </>
                )}
              </button>
            </div>
          </>
        ) : (
          /* ========================================================================= */
          /* 2. PAID SECURE CHECKOUT FLOW (RAZORPAY PAYMENT WITH ORDER SUMMARY & COUPON)*/
          /* ========================================================================= */
          <>
            {/* Header */}
            <div className="flex justify-between items-center px-5 sm:px-6 py-5 border-b border-slate-200 bg-slate-50">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-blue-50 border border-blue-200 text-blue-600 flex items-center justify-center">
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-heading font-extrabold text-slate-900">Secure Checkout</h2>
                  <p className="text-[10px] text-blue-600 font-bold uppercase tracking-wider">Encrypted Transaction</p>
                </div>
              </div>
              <button
                onClick={onClose}
                disabled={isLoading}
                className="p-1.5 rounded-xl hover:bg-slate-100 text-slate-500 hover:text-slate-900 transition-colors cursor-pointer disabled:opacity-50"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Body */}
            <div className="p-5 sm:p-6 space-y-5">
              {/* Order Summary */}
              <div className="space-y-2">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">Order Summary</span>
                <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
                  {courses.map((c) => (
                    <div key={c.id} className="flex justify-between items-start text-xs">
                      <span className="font-bold text-slate-800 pr-3">{c.title}</span>
                      <span className="font-bold text-slate-700 shrink-0">₹{rawPrice}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Subtotal & Total Pricing Details */}
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5 text-xs">
                <div className="flex justify-between text-slate-600 font-medium">
                  <span>Subtotal</span>
                  <span>₹{rawPrice}</span>
                </div>

                {appliedCoupon && (
                  <div className="flex justify-between text-emerald-600 font-semibold items-center">
                    <span className="flex items-center gap-1.5">
                      <Tag className="w-3.5 h-3.5" /> Coupon ({appliedCoupon.code} - {appliedCoupon.discountPercent}% OFF)
                    </span>
                    <span>-₹{discountAmount}</span>
                  </div>
                )}

                <div className="pt-2.5 border-t border-slate-200 flex justify-between items-center">
                  <span className="font-extrabold text-slate-900 text-sm">Total</span>
                  <span className="font-heading font-black text-xl text-blue-700">
                    ₹{effectivePrice}
                  </span>
                </div>
              </div>

              {/* Coupon Code Input & Apply Button (Visible in Paid Flow Only) */}
              <div className="space-y-2">
                <label className="text-xs font-bold text-slate-700 flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <Tag className="w-3.5 h-3.5 text-indigo-600" /> Have a Coupon Code?
                  </span>
                  {appliedCoupon && (
                    <button
                      type="button"
                      onClick={handleRemoveCoupon}
                      className="text-[10px] text-rose-600 hover:underline cursor-pointer"
                    >
                      Remove
                    </button>
                  )}
                </label>

                <div className="flex flex-col min-[420px]:flex-row gap-2">
                  <input
                    type="text"
                    value={couponCode}
                    onChange={(e) => {
                      const next = e.target.value.toUpperCase();
                      couponCodeRef.current = next;
                      setCouponCode(next);
                      setCouponError('');
                    }}
                    placeholder="Enter code (e.g. KAIZENQ1)"
                    aria-label="Coupon code"
                    autoComplete="off"
                    autoCapitalize="characters"
                    spellCheck={false}
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void handleApplyCoupon(); } }}
                    // Not disabled while auto-checking: disabling would drop
                    // focus and close the mobile keyboard mid-typing.
                    disabled={Boolean(appliedCoupon) || isLoading}
                    className="flex-1 min-w-0 px-3.5 py-3 bg-white border border-slate-300 rounded-xl text-sm text-slate-900 focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/30 uppercase transition-all font-mono placeholder:text-slate-400 disabled:bg-slate-100 disabled:opacity-70"
                  />
                  <button
                    type="button"
                    onClick={() => void handleApplyCoupon()}
                    disabled={!couponCode.trim() || Boolean(appliedCoupon) || isApplyingCoupon || isLoading}
                    className="px-5 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shadow-xs shrink-0"
                  >
                    {isApplyingCoupon ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin mx-auto" />
                    ) : (
                      'Apply'
                    )}
                  </button>
                </div>

                {couponError && (
                  <p className="text-[11px] text-rose-700 font-semibold bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-2 flex items-center gap-1">
                    <AlertCircle className="w-3 h-3" /> {couponError}
                  </p>
                )}

                {isApplyingCoupon && !appliedCoupon && (
                  <p role="status" className="text-[11px] text-indigo-600 font-semibold flex items-center gap-1.5">
                    <Loader2 className="w-3 h-3 animate-spin" /> Coupon check chestunnam…
                  </p>
                )}

                {!appliedCoupon && !isApplyingCoupon && !couponError && (
                  <p className="text-[11px] text-slate-500 font-medium">
                    Code enter cheyyi — automatic ga check chestam, Apply click avasaram ledu.
                  </p>
                )}

                {appliedCoupon && (
                  <div
                    role="status"
                    className="p-3 rounded-xl bg-emerald-50 border border-emerald-300 space-y-0.5"
                  >
                    <p className="text-xs font-extrabold text-emerald-800 flex items-center gap-1.5">
                      <Sparkles className="w-4 h-4 text-emerald-600 shrink-0" />
                      Coupon applied! Enroll Now click cheyyi
                    </p>
                    <p className="text-[11px] font-semibold text-emerald-700 flex items-center gap-1">
                      <CheckCircle2 className="w-3 h-3 shrink-0" />
                      {appliedCoupon.code} applied successfully — ₹{discountAmount} save ayyindi. Total ippudu ₹{effectivePrice}.
                    </p>
                  </div>
                )}
              </div>

              {/* Inline Error Message */}
              {errorMessage && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 flex items-start gap-2.5 text-rose-700 text-xs">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-600 mt-0.5" />
                  <span>{errorMessage}</span>
                </div>
              )}
            </div>

            {/* Footer Actions */}
            <div className="p-5 sm:p-6 pt-2 pb-5 sm:pb-6 border-t border-slate-200 bg-white space-y-3">
              <button
                ref={enrollButtonRef}
                onClick={handleRazorpayCheckout}
                disabled={isLoading}
                className={`w-full py-3.5 px-6 rounded-2xl bg-linear-to-r from-blue-600 via-indigo-600 to-blue-700 hover:from-blue-500 hover:to-indigo-500 text-white font-extrabold text-xs tracking-wide shadow-lg shadow-blue-600/20 hover:shadow-blue-600/35 transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${appliedCoupon ? 'ring-4 ring-emerald-400/70' : ''} ${enrollPulse ? 'animate-pulse' : ''}`}
              >
                {isLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Processing with Razorpay...</span>
                  </>
                ) : (
                  <>
                    <CreditCard className="w-4 h-4" />
                    <span>{appliedCoupon ? `Enroll Now — Pay ₹${effectivePrice}` : `Pay with Razorpay (₹${effectivePrice})`}</span>
                  </>
                )}
              </button>

              <p className="text-center text-[10px] text-slate-500 flex items-center justify-center gap-1.5 font-medium">
                <Lock className="w-3 h-3 text-slate-500" />
                <span>Payments are securely processed by Razorpay</span>
              </p>
            </div>
          </>
        )}
      </motion.div>
    </div>
  );
};

export default CheckoutModal;
