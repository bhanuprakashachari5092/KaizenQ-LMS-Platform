import { collection, doc, getDocs, onSnapshot, orderBy, query, setDoc } from 'firebase/firestore';
import { API_BASE_URL, API_CONFIGURED, AI_API_BASE_URL, AI_API_CONFIGURED, ensureJsonResponse } from '@/config/api';
import { db, firebaseAuth, isFirebaseConfigured } from '@/lib/firebase';

export interface TransactionRecord {
  id: string;
  user_id: string;
  studentName: string;
  studentEmail: string;
  courseId: string;
  courseTitle: string;
  amount: number;
  currency: string;
  paymentMethod: string;
  orderId: string;
  paymentId: string;
  couponCode?: string;
  status: 'Completed';
  verification?: string;
  paidAt: string;
}

const LOCAL_TX_KEY = 'kaizenq_completed_transactions_v1';

function readLocalTransactions(): TransactionRecord[] {
  try {
    const raw = localStorage.getItem(LOCAL_TX_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalTransactions(list: TransactionRecord[]): void {
  try {
    localStorage.setItem(LOCAL_TX_KEY, JSON.stringify(list));
  } catch {
    // ignore
  }
}

export interface PaymentOrderResponse {
  success: boolean;
  alreadyEnrolled?: boolean;
  freeCourse?: boolean;
  orderId?: string;
  razorpayOrderId?: string;
  keyId?: string;
  amount?: number;
  amountInPaise?: number;
  currency?: string;
  course?: {
    id: string;
    title: string;
    price: number;
  };
  couponApplied?: boolean;
  couponCode?: string;
  discountAmount?: number;
  originalAmount?: number;
  finalAmount?: number;
  paymentId?: string;
  enrollment?: any;
  error?: string;
  message?: string;
}

export interface PaymentVerifyResponse {
  success: boolean;
  /** True when only the Razorpay signature was checked; enrollment is NOT confirmed. */
  signatureVerified?: boolean;
  alreadyEnrolled?: boolean;
  payment?: any;
  enrollment?: any;
  error?: string;
}

export class PaymentService {
  /**
   * 1. Request backend to create a verified payment order (authoritative coupon recalculation)
   */
  async createPaymentOrder(
    courseId: string,
    studentInfo: {
      uid: string;
      email?: string;
      name?: string;
    },
    token?: string,
    couponCode?: string
  ): Promise<PaymentOrderResponse> {
    if (!API_CONFIGURED) {
      return {
        success: false,
        error:
          'Payments are not configured on this deployment (backend API URL missing). Please contact support.',
      };
    }
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      } else if (studentInfo.uid) {
        headers['x-user-id'] = studentInfo.uid;
        if (studentInfo.email) headers['x-user-email'] = studentInfo.email;
      }

      const res = await fetch(`${API_BASE_URL}/payments/create-order`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          courseId,
          studentId: studentInfo.uid,
          studentEmail: studentInfo.email,
          studentName: studentInfo.name,
          couponCode: couponCode ? couponCode.trim().toUpperCase() : undefined,
        }),
      });

      ensureJsonResponse(res, 'Payment API');
      const data = await res.json();
      return data;
    } catch (err: any) {
      console.error('[PaymentService] createPaymentOrder error:', err);
      return {
        success: false,
        error: err?.message || 'Failed to initialize payment order',
      };
    }
  }

  /**
   * 2. Send transaction details for server-side verification
   */
  async verifyPayment(
    verificationData: {
      orderId: string;
      paymentId?: string;
      signature?: string;
      studentId: string;
      studentEmail?: string;
      studentName?: string;
      courseId?: string;
    },
    token?: string
  ): Promise<PaymentVerifyResponse> {
    try {
      if (!API_CONFIGURED) {
        // No backend to bind payment<->course<->student or create the
        // enrollment. A signature check alone must never enroll (audit C3).
        return this.verifySignatureOnly(verificationData);
      }
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      } else if (verificationData.studentId) {
        headers['x-user-id'] = verificationData.studentId;
        if (verificationData.studentEmail) headers['x-user-email'] = verificationData.studentEmail;
      }

      const res = await fetch(`${API_BASE_URL}/payments/verify`, {
        method: 'POST',
        headers,
        body: JSON.stringify(verificationData),
      });

      if (res.ok) {
        ensureJsonResponse(res, 'Payment API');
        return await res.json();
      }

      // Backend rejected/unavailable: a signature check alone does not create
      // an enrollment, so it is reported as signatureVerified, not success.
      return this.verifySignatureOnly(verificationData);

    } catch (err: any) {
      console.error('[PaymentService] verifyPayment error:', err);
      return {
        success: false,
        error: err?.message || 'Payment verification failed',
      };
    }
  }

  /**
   * Signature-only check against the AI service. This proves the Razorpay
   * signature is genuine; it does NOT bind the payment to a course/student
   * and does NOT create an enrollment, so success is always false here.
   * Enrollment requires the backend /payments/verify (or Razorpay webhook).
   */
  private async verifySignatureOnly(verificationData: {
    orderId: string;
    paymentId?: string;
    signature?: string;
  }): Promise<PaymentVerifyResponse> {
    if (AI_API_CONFIGURED && verificationData.signature && verificationData.paymentId) {
      try {
        const sigRes = await fetch(`${AI_API_BASE_URL}/payments/verify-signature`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            razorpay_order_id: verificationData.orderId,
            razorpay_payment_id: verificationData.paymentId,
            razorpay_signature: verificationData.signature,
          }),
        });
        if (sigRes.ok) {
          const sigData = await sigRes.json().catch(() => ({}));
          if (sigData.configured && !sigData.verified) {
            return { success: false, error: 'Invalid Razorpay payment signature.' };
          }
          if (sigData.verified) {
            return {
              success: false,
              signatureVerified: true,
              error:
                'Payment signature verified, but enrollment could not be confirmed by the server yet. ' +
                'Please contact support with your payment ID; do not pay again.',
            };
          }
        }
      } catch {}
    }
    return {
      success: false,
      error:
        'Payment verification server is unavailable. If money was deducted, contact support with your payment ID; do not pay again.',
    };
  }

  /**
   * 3. Fetch Payment details
   */
  async getPayment(paymentId: string, token?: string, studentId?: string): Promise<any> {
    try {
      const headers: Record<string, string> = {};
      if (token) headers['Authorization'] = `Bearer ${token}`;
      if (studentId) headers['x-user-id'] = studentId;

      const res = await fetch(`${API_BASE_URL}/payments/${paymentId}`, { headers });
      return await res.json();
    } catch (err) {
      return null;
    }
  }

  /**
   * 4. Cache a payment receipt locally for display only.
   * Audit fix (C3): the browser must NOT write "Completed" payment records to
   * Firestore — payment truth comes from the server (backend verify + Razorpay
   * webhook). Firestore rules now deny client creates on `payments`.
   */
  async recordCompletedPayment(
    input: Omit<TransactionRecord, 'id' | 'status' | 'paidAt'> & { paidAt?: string }
  ): Promise<TransactionRecord> {
    const uid = firebaseAuth?.currentUser?.uid || input.user_id || 'anonymous';
    const txId = (input.paymentId || input.orderId || `pay_${Date.now()}`).replace(/[^a-zA-Z0-9_-]/g, '_');
    const record: TransactionRecord = {
      ...input,
      id: txId,
      user_id: uid,
      status: 'Completed',
      paidAt: input.paidAt || new Date().toISOString(),
    };

    const existing = readLocalTransactions().filter((t) => t.id !== record.id);
    writeLocalTransactions([record, ...existing]);

    // Best-effort Firestore record so admin can see the payment. This is a
    // client claim, NOT server verification: verification field says so.
    // Requires payments rule: create own uid. Denial is non-fatal.
    try {
      if (db && uid !== 'anonymous') {
        await setDoc(doc(db, 'payments', txId), { ...record, verification: 'client_unverified' }, { merge: true });
      }
    } catch (e) { console.warn('[PaymentService] Firestore payment record denied/unavailable:', e); }

    return record;
  }

  /**
   * 5. Fetch all completed course transactions for Admin Transaction History.
   * Only server-verified records count: a browser-written
   * `client_unverified` claim is never shown as revenue.
   */
  private static isVerifiedCompleted(t: TransactionRecord): boolean {
    const status = String(t.status || '').toLowerCase();
    return (status === 'completed' || status === 'paid') && t.verification !== 'client_unverified';
  }

  async getAllTransactions(): Promise<TransactionRecord[]> {
    if (!isFirebaseConfigured || !db) {
      throw new Error('Firebase is not configured, so payment history cannot be loaded.');
    }
    const snap = await getDocs(query(collection(db, 'payments'), orderBy('paidAt', 'desc')));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<TransactionRecord, 'id'>) }))
      .filter((t) => PaymentService.isVerifiedCompleted(t))
      .sort((a, b) => new Date(b.paidAt || 0).getTime() - new Date(a.paidAt || 0).getTime());
  }

  /** Real-time verified transactions for Admin ERP (live Firestore). */
  subscribeToTransactions(
    callback: (list: TransactionRecord[]) => void,
    onError?: (error: Error) => void
  ): () => void {
    if (!isFirebaseConfigured || !db) {
      onError?.(new Error('Firebase is not configured, so payment history cannot be loaded.'));
      callback([]);
      return () => {};
    }
    return onSnapshot(
      query(collection(db, 'payments'), orderBy('paidAt', 'desc')),
      (snap) => {
        callback(
          snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<TransactionRecord, 'id'>) }))
            .filter((t) => PaymentService.isVerifiedCompleted(t))
            .sort((a, b) => new Date(b.paidAt || 0).getTime() - new Date(a.paidAt || 0).getTime())
        );
      },
      (err) => onError?.(err instanceof Error ? err : new Error(String(err)))
    );
  }
}

export const paymentService = new PaymentService();
