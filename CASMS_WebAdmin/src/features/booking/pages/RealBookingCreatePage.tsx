import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome';
import { CruisePackageCabinSelection } from '../components/CruisePackageCabinSelection';
import { cruisePackageApi } from '@/domain/cruise-package';
import { bookingCruisePackageSelectionErrors } from '../api/real-booking-api';
import { businessCopy } from '@/shared/i18n/business-copy';

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router';
import { PermissionLink as Link } from '@/shared/ui';
import { useSessionAccess } from '@/shared/auth';
import { useReadQuery } from '@/shared/api';
import { Badge, Button, ButtonLink, Empty, Field, Loading, Modal, Notice, PageHeader, Panel, RecordFacts, useUnsavedFormGuard } from '@/shared/ui';
import { bookingFieldErrors, bookingPackageErrors, realBookingApi, type BookingDraft } from '../api/real-booking-api';
import { createQuotedBooking, quotedBookingRecovery, quoteSelection, recoverQuotedBooking, requestBookingQuote, type BookingQuoteIntent } from '../api/booking-quote-api';
import { CabinPassengerFields, PassengerDetailsFields } from '../components/LiveBookingFields';
import { BookingReadState, RealBookingFrame } from '../components/RealBookingUI';
import { bookingMutationFailure, bookingTransactionFailure } from '../model/booking-mutation';
import { eligibleCabins } from '../model/booking-cabin-selection';
import { blankBookingPerson, initialLiveBooking, useLiveBooking } from '../model/live-booking-context';
import { availableBookingStep } from '../model/booking-progress';
import { catalogReturn } from '../model/live-booking-navigation';
import { bookingBirthDate, bookingWhen } from '../model/real-booking-view';

import { ApiError } from '@/shared/api';
import { BookingRecord } from '../components/BookingRecord';
import { bookingMoney, cabinTypeName } from '../model/booking-presentation';
import styles from '../components/LiveBooking.module.css';
import agentStyles from '../components/BookingAgent.module.css';
import { previewCabinPrices } from '../api/cabin-only-api';
import { bookingRoomEvidence, bookingSaleLabels, bookingSaleMode, roomSelection, validRoomSelection, type RoomRequest } from '../model/cabin-only-booking';
import { CabinOnlyRoomSelection } from '../components/CabinOnlyRoomSelection';
import { CabinOnlyBookingSummary, CabinOnlyPricePreview } from '../components/CabinOnlyBookingSummary';
import { AgentV3OptionalAddonsSection } from '../components/AgentV3OptionalAddonsSection';
import { bookingV3AddonsErrors, clearV3Addons, v3AddonsApi } from '../api/v3-addons-api';
import { useBookingModelRenderer } from '../components/BookingModelIntegration';
import { BookingShipModel, type BookingModelRenderer } from '../components/BookingShipModel';
import { readBookingRecovery, writeBookingRecovery, type BookingRecovery } from '../model/booking-agent';
const labels = ['Chọn chuyến và phòng', 'Hành khách và thanh toán', 'Xem lại và xác nhận'];
const shortLabels = ['Chọn cabin', 'Hành khách', 'Xem lại'];
const descriptions = ['Chọn chuyến khởi hành và bố trí phòng theo phương án đang mở bán.', 'Điền thông tin hành khách và chọn kế hoạch thanh toán. Bước này chưa thu tiền.', 'Kiểm tra lựa chọn và thông tin liên hệ. Bạn có thể quay lại sửa trước khi gửi.'];
const plans: Record<string, string> = { STAGES: 'Thanh toán theo đợt', DEPOSIT: 'Đặt cọc & thanh toán phần còn lại', FULL: 'Thanh toán toàn bộ' };
function useBookingCruiseReads(userId: string | null | undefined, cruiseId: string) {
    const cruises = useReadQuery('booking-published-cruises:' + userId, realBookingApi.cruises);
    const selected = cruises.data?.find(item => item.cruiseId === cruiseId);
    const selectedId = String(selected?.cruiseId ?? '');
    const fareCruiseId = bookingSaleMode(selected) === 'cabin-only' ? '' : selectedId;
    const loadCabins = useCallback((signal: AbortSignal) => selectedId
        ? realBookingApi.cabins(selectedId, signal) : Promise.resolve(null), [selectedId]);
    const loadFares = useCallback((signal: AbortSignal) => fareCruiseId
        ? cruisePackageApi.available(fareCruiseId, signal) : Promise.resolve(null), [fareCruiseId]);
    const cabins = useReadQuery('booking-available-cabins:' + selectedId, loadCabins);
    const fares = useReadQuery('booking-fares:' + fareCruiseId, loadFares);
    const mode = cruises.stale ? 'unverified' : bookingSaleMode(selected, fares.stale ? null : fares.data);
    const legacyCruiseId = mode === 'legacy' ? selectedId : '';
    const v3AddonsCruiseId = mode === 'cabin-only' ? selectedId : '';
    const loadPackages = useCallback((signal: AbortSignal) =>
        realBookingApi.packagesForCruise(legacyCruiseId, signal), [legacyCruiseId]);
    const loadV3Bundles = useCallback((signal: AbortSignal) =>
        v3AddonsCruiseId ? v3AddonsApi.availableBundles(v3AddonsCruiseId, signal) : Promise.resolve(null), [v3AddonsCruiseId]);
    const loadV3Insurance = useCallback((signal: AbortSignal) =>
        v3AddonsCruiseId ? v3AddonsApi.optionalInsuranceAddons(v3AddonsCruiseId, signal) : Promise.resolve(null), [v3AddonsCruiseId]);
    const packages = useReadQuery('booking-cruise-packages:' + legacyCruiseId, loadPackages);
    const v3Bundles = useReadQuery('booking-v3-bundles:' + userId + ':' + v3AddonsCruiseId, loadV3Bundles);
    const v3Insurance = useReadQuery('booking-v3-insurance:' + userId + ':' + v3AddonsCruiseId, loadV3Insurance);
    return { cruises, selected, mode, cabins, fares, packages, legacyCruiseId, v3Bundles, v3Insurance };
}

function useCabinPricePreview(cruiseId: string, request: string) {
    const load = useCallback((signal: AbortSignal) =>
        request && cruiseId
            ? previewCabinPrices(cruiseId, JSON.parse(request) as RoomRequest[], signal)
            : Promise.resolve(null), [request, cruiseId]);
    return useReadQuery('booking-cabin-preview:' + cruiseId + ':' + request, load);
}

export function RealBookingCreatePage({ step: routeStep, renderShipModel }: {
    step?: 1 | 2 | 3;
    renderShipModel?: BookingModelRenderer;
}) {
    return <ExistingBookingFlow step={routeStep} renderShipModel={renderShipModel}/>;
}
function ExistingBookingFlow({ step: routeStep, renderShipModel }: {
    step?: 1 | 2 | 3;
    renderShipModel?: BookingModelRenderer;
}) {
    const [params] = useSearchParams(), navigate = useNavigate();
    const step = routeStep ?? (params.get('step') === '2' ? 2 : params.get('step') === '3' ? 3 : 1);
    const { draft: storedDraft, setDraft, saved, setSaved, uncertain, setUncertain, busy, setBusy, submitError: error, setSubmitError: setError, errors, setErrors, submissionLockRef } = useLiveBooking();
    const access = useSessionAccess(), heading = useRef<HTMLHeadingElement>(null);
    const [pendingRecovery, setPendingRecovery] = useState<BookingRecovery | null>(() => access.userId ? readBookingRecovery(access.userId) : null);
    const [recoveryError, setRecoveryError] = useState('');
    const [savedCabinOnly, setSavedCabinOnly] = useState(false);
    const [review, setReview] = useState(false), [copied, setCopied] = useState('');
    const form = useRef<HTMLFormElement>(null);
    const [receivedQuote, setQuoteIntent] = useState<(BookingQuoteIntent & { saleMode: keyof typeof bookingSaleLabels }) | null>(null), [quoteExpired, setQuoteExpired] = useState(false), [quoteUnknown, setQuoteUnknown] = useState(false);
    const { cruises, selected, mode, cabins, fares, packages, legacyCruiseId, v3Bundles, v3Insurance } = useBookingCruiseReads(access.userId, storedDraft.cruiseId);
    const cabinOnly = mode === 'cabin-only';
    const legacyCabinOnly = mode === 'legacy-cabin-only';
    const draft: BookingDraft = { ...storedDraft, currency: selected?.saleCurrency ?? '', cabinOnly, legacyCabinOnly };
    const integratedModel = useBookingModelRenderer();
    const model = renderShipModel ?? integratedModel;
    const quoteIntent = receivedQuote?.saleMode === mode && receivedQuote.selection === quoteSelection(draft) ? receivedQuote : null;
    const [previewRequest, setPreviewRequest] = useState('');
    const rooms = cabinOnly ? roomSelection(draft) : [];
    const validRooms = cabinOnly && !cabins.stale && validRoomSelection(rooms, cabins.data ?? []);
    const roomRequest = validRooms ? JSON.stringify(rooms) : '';
    const activePreview = previewRequest === roomRequest ? roomRequest : '';
    const preview = useCabinPricePreview(selected?.cruiseId ?? '', activePreview);
    const currentPreview = activePreview && !preview.stale ? preview.data : null;
    const comparedPreview = activePreview ? preview.data : null;
    const previewPrices = new Map(comparedPreview?.rooms.map(room => [room.cabinId, room.roomAmountVnd]));
    const comparedPrices = new Map(cabins.data?.map(room => [room.cabinId, room.approvedRoomPriceVnd]));
    const priceChanged = Boolean(cabinOnly && quoteIntent?.quote.lineItems?.some(line =>
        (comparedPreview && line.roomRateApprovalRevision !== comparedPreview.approvedRevision)
        || (line.cabinPrice != null && line.cabinPrice > 0
            && line.cabinPrice !== (previewPrices.get(line.cabinId ?? '') ?? comparedPrices.get(line.cabinId ?? '')))));
    const passengerOrder = cabinOnly ? rooms.flatMap(room =>
        draft.passengers.flatMap((person, index) => person.cabinId === room.cabinId ? [index] : [])) : undefined;
    useEffect(() => {
        if (!quoteIntent?.quote.expiresAt)
            return;
        const remaining = Date.parse(quoteIntent.quote.expiresAt) - Date.now();
        const timer = setTimeout(() => setQuoteExpired(true), Math.max(0, remaining));
        return () => clearTimeout(timer);
    }, [quoteIntent]);
    const [validationAttempt, setValidationAttempt] = useState(0);
    const [allowedPlanRecovery, setAllowedPlanRecovery] = useState<{ cruiseId: string; plans: BookingDraft['paymentPlan'][] } | null>(null);
    const back = catalogReturn(params.get('from')), requestedCruise = params.get('cruiseId');
    useEffect(() => {
        if (requestedCruise && requestedCruise !== draft.cruiseId && !busy && !uncertain && !saved) {
            setDraft(current => ({ ...current, currency: '', cruiseId: requestedCruise, passengers: current.passengers.map(person => clearV3Addons({ ...person, cabinId: '', tourPackageId: '', cabinSelectionMode: undefined, cabinGroupKey: undefined, farePackageOfferId: undefined, farePackagePriceRevisionId: undefined })) }));
            setSaved(null);
            setErrors({});
        }
    }, [requestedCruise, draft.cruiseId, busy, uncertain, saved, setDraft, setSaved, setErrors]);
    const hasMounted = useRef(false);
    useEffect(() => {
        const first = form.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
        if (first) {
            first.focus();
            hasMounted.current = true;
            return;
        }
        if (hasMounted.current) {
            heading.current?.focus();
        } else {
            hasMounted.current = true;
        }
    }, [step, validationAttempt, saved]);
    const dirty = !saved && draft.passengers.some(person => person.fullName || person.email || person.documentNumber || person.phoneNumber);
    const unsavedGuard = useUnsavedFormGuard(dirty, busy, (current, next) => current.pathname !== next.pathname);
    useEffect(() => {
        if (saved && savedCabinOnly && !busy) {
            void navigate('/booking-agent/bookings/' + encodeURIComponent(saved.bookingId), { replace: true });
        }
    }, [saved, savedCabinOnly, busy, navigate]);
    const lastAvailableStep = mode === 'unverified' || Object.keys(bookingCruisePackageSelectionErrors(draft, fares.data)).length
        ? 1 : availableBookingStep(draft, selected, cabins.data, packages.data);
    const choicesLoading = cruises.loading || cabins.loading || fares.loading || (legacyCruiseId && packages.loading);
    const choicesStale = cruises.stale || cabins.stale || (!cabinOnly && fares.stale)
        || (mode === 'legacy' && draft.passengers.some(person => person.tourPackageId) && packages.stale);
    const readyQuote = !choicesStale && !quoteExpired && !uncertain && (!requestedCruise || requestedCruise === draft.cruiseId) ? quoteIntent : null;
    const readiness = useRef<{ quote: typeof readyQuote; actor: typeof access.userId; draft: BookingDraft } | null>(null);
    useLayoutEffect(() => {
        readiness.current = { quote: readyQuote, actor: access.userId, draft: storedDraft };
        return () => { readiness.current = null; };
    }, [readyQuote, access.userId, storedDraft]);
    function resetSelectionEvidence() {
        setQuoteIntent(null);
        setPreviewRequest('');
        setError('');
    }
    function stepPath(next: number, cruiseId = draft.cruiseId) {
        const query = new URLSearchParams({ from: back });
        if (cruiseId)
            query.set('cruiseId', cruiseId);
        query.set('step', String(next));
        return ('/booking-agent/bookings/new') + '?' + query;
    }
    function validate(nextStep: number) {
        const invalid = bookingFieldErrors(draft, selected, cabins.data, undefined, nextStep);
        if (draft.cruiseId && mode === 'unverified') invalid['real-booking-cruise'] = 'Cần xác minh lại phương án thương mại và tiền tệ của chuyến.';
        if (nextStep !== 1 && !draft.passengers[0]?.email.trim())
            invalid['person-0-email'] = 'Cần nhập email của hành khách đại diện để tiếp nhận đặt chỗ và hướng dẫn hợp đồng.';
        if (nextStep !== 2) {
            if (!legacyCabinOnly) Object.assign(invalid, bookingPackageErrors(draft, packages.data));
            if (cabinOnly) Object.assign(invalid, bookingV3AddonsErrors(draft.passengers, draft.cruiseId, v3Bundles.data, v3Insurance.data, {
                bundlesUnavailable: v3Bundles.loading || Boolean(v3Bundles.error) || v3Bundles.stale,
                insuranceUnavailable: v3Insurance.loading || Boolean(v3Insurance.error) || v3Insurance.stale,
            }));
            Object.assign(invalid, bookingCruisePackageSelectionErrors(draft, fares.data));
            if (fares.data?.fareManaged) {
                draft.passengers.forEach((p, i) => {
                    if (p.cabinSelectionMode !== 'CATEGORY_HOLD' && !invalid[`person-${i}-cabinId`]
                        && !eligibleCabins(cabins.data ?? [], draft.passengers, i, fares.data).some(c => c.cabinId === p.cabinId)) {
                        invalid[`person-${i}-cabinId`] = 'Cabin không còn phù hợp với lựa chọn của cả nhóm. Vui lòng chọn lại.';
                    }
                });
            }
        }
        setErrors(invalid);
        if (Object.keys(invalid).length)
            setValidationAttempt(value => value + 1);
        return invalid;
    }
    function showInvalid(invalid: Record<string, string>) {
        const first = Object.keys(invalid)[0];
        const target = first === 'real-booking-cruise' || first.endsWith('-cabinId') || first.endsWith('-tourPackageId') || first.endsWith('-farePackageOfferId') || first.endsWith('-cabinSelectionMode') || first.endsWith('-cabinGroupKey') || first.endsWith('-servicePackageId') || first.endsWith('-packageVoucherCode') || first.endsWith('-optionalInsuranceSelectionId') ? 1 : 2;
        navigate(stepPath(target));
    }

    async function next(event: FormEvent) {
        event.preventDefault();
        if (busy || uncertain || quoteUnknown || choicesStale || mode === 'unverified')
            return;
        const invalid = validate(step);
        if (Object.keys(invalid).length) {
            showInvalid(invalid);
            return;
        }
        setError('');
        if (step < 3) {
            setQuoteIntent(null);
            navigate(stepPath(step + 1));
        } else if (quoteIntent && !quoteExpired) {
            setReview(true);
        } else {
            if (submissionLockRef.current)
                return;
            submissionLockRef.current = true;
            setBusy(true);
            setQuoteIntent(null);
            try {
                if (!access.userId) throw new ApiError('Phiên nhân viên chưa sẵn sàng.', 401);
                const intent = await requestBookingQuote(draft);
                setQuoteIntent({ ...intent, saleMode: mode });
                setQuoteExpired(false);
            }
            catch (value) {
                setError(bookingTransactionFailure(value));
                if (value instanceof ApiError && [400, 409, 422].includes(value.status)) {
                    cabins.retry();
                    fares.retry();
                    if (cabinOnly) {
                        v3Bundles.retry();
                        v3Insurance.retry();
                    }
                }
                if (value instanceof ApiError && value.code === 'PAYMENT_SCHEDULE_UNAVAILABLE') {
                    const options = (value.details as { eligiblePaymentPlans?: unknown } | undefined)?.eligiblePaymentPlans;
                    if (Array.isArray(options) && options.every(option => ['FULL', 'DEPOSIT', 'STAGES'].includes(option)))
                        setAllowedPlanRecovery({ cruiseId: draft.cruiseId, plans: options });
                }
                if (cabinOnly && value instanceof ApiError && ['CABIN_ROOM_UNAVAILABLE', 'CABIN_ROOM_RATE_NOT_APPROVED'].includes(value.code ?? '')) {
                    setPreviewRequest('');
                    navigate(stepPath(1));
                }
                if (!cabinOnly && mutationOutcomeUnknown(value))
                    setQuoteUnknown(true);
            }
            finally {
                submissionLockRef.current = false;
                setBusy(false);
            }
        }
    }
    async function submit() {
        if (submissionLockRef.current || !readyQuote)
            return;
        const invalid = validate(3);
        if (Object.keys(invalid).length) {
            setReview(false);
            showInvalid(invalid);
            return;
        }
        submissionLockRef.current = true;
        setBusy(true);
        setError('');
        let writeStarted = false;
        try {
            const owner = access.userId;
            if (!owner) throw new ApiError('Phiên nhân viên chưa sẵn sàng. Đăng nhập lại trước khi gửi.', 401);
            const pending = quotedBookingRecovery(draft, readyQuote);
            const result = await createQuotedBooking(draft, readyQuote, () => {
                const latest = readiness.current;
                if (latest?.quote !== readyQuote || latest.actor !== owner || latest.draft !== storedDraft)
                    throw new ApiError('', 409, 'QUOTE_SELECTION_MISMATCH');
                writeBookingRecovery(owner, pending);
                writeStarted = true;
                setPendingRecovery(pending);
            });
            writeBookingRecovery(owner, null);
            setPendingRecovery(null);
            setSavedCabinOnly(cabinOnly);
            setSaved(result);
            setReview(false);
        }
        catch (value) {
            const failure = bookingMutationFailure(value);
            setError(!writeStarted && failure.uncertain ? 'Chưa kiểm tra được báo giá nên chưa gửi đặt chỗ. Hãy tải lại và yêu cầu báo giá mới.' : failure.message);
            const outcomeUnknown = writeStarted && failure.uncertain;
            setUncertain(outcomeUnknown);
            if (!outcomeUnknown) {
                if (writeStarted && access.userId) writeBookingRecovery(access.userId, null);
                setPendingRecovery(null);
                setReview(false);
                setQuoteIntent(null);
                setPreviewRequest('');
                cabins.retry();
                packages.retry();
                cruises.retry();
                fares.retry();
                if (cabinOnly) {
                    v3Bundles.retry();
                    v3Insurance.retry();
                }
                if (value instanceof ApiError && ['CABIN_ROOM_UNAVAILABLE', 'CABIN_ROOM_RATE_NOT_APPROVED', 'CABIN_ONLY_SELECTION_INVALID', 'SALE_SUSPENDED', 'PACKAGE_NOT_AVAILABLE_FOR_CRUISE', 'PACKAGE_NOT_ACTIVE', 'INVALID_CRUISE_STATUS'].includes(value.code ?? '')
                    || (!cabinOnly && failure.conflict))
                    navigate(stepPath(1));
            }
        }
        finally {
            submissionLockRef.current = false;
            setBusy(false);
        }
    }
    async function recover() {
        if (!pendingRecovery || submissionLockRef.current || busy) return;
        submissionLockRef.current = true; setBusy(true); setRecoveryError('');
        try {
            const result = await recoverQuotedBooking(pendingRecovery);
            if (access.userId) writeBookingRecovery(access.userId, null);
            setPendingRecovery(null); setReview(false); setUncertain(false); setSavedCabinOnly(Boolean(pendingRecovery.cabinOnlyQuoteId)); setSaved(result);
        } catch (value) {
            setRecoveryError(value instanceof ApiError && value.status === 404
                ? 'Chưa tìm thấy kết quả. Yêu cầu có thể chưa hoàn tất; không tạo lại đặt chỗ. Tải lại kết quả sau hoặc liên hệ bộ phận hỗ trợ.'
                : bookingTransactionFailure(value));
        } finally { submissionLockRef.current = false; setBusy(false); }
    }
    async function copyReference() {
        if (!saved)
            return;
        try {
            await navigator.clipboard.writeText(saved.bookingReference);
            setCopied('Đã sao chép mã đặt chỗ.');
        }
        catch {
            setCopied('Chưa sao chép được. Bạn có thể chọn và sao chép mã hiển thị bên trên.');
        }
    }
    if (pendingRecovery && !review) return <RealBookingFrame><PageHeader title="Kiểm tra kết quả đặt chỗ" actions={<ButtonLink tone="secondary" to="/booking-agent/bookings">Về danh sách đặt chỗ</ButtonLink>} /><Notice title="Đang giữ tham chiếu yêu cầu đã gửi" tone="warning">Không tạo lại đặt chỗ khi kết quả chưa xác định. Tham chiếu được giữ cho tài khoản này sau khi tải lại trang; kiểm tra kết quả không gửi thêm yêu cầu tạo đặt chỗ.</Notice>{busy && <Loading label="Đang xử lý yêu cầu đặt chỗ…" />}{recoveryError && <Notice title="Chưa phục hồi được kết quả" tone="error">{recoveryError}</Notice>}<Button busy={busy} onClick={() => void recover()}>Kiểm tra kết quả đã gửi</Button></RealBookingFrame>;
    if (saved)
        return <RealBookingFrame><PageHeader title="Đã tiếp nhận đặt chỗ"/>{bookingRoomEvidence(saved).mode === 'unverified' && savedCabinOnly
            && <Notice title="Đã đọc lại đặt chỗ và phân bổ phòng" tone="warning">Hồ sơ chưa cung cấp mã nhóm phòng. Mở chi tiết để xem thông tin giữ phòng và thanh toán.</Notice>}<p className={styles.reference}>{saved.bookingReference}</p><div className={styles.actions}><ButtonLink to={'/booking-agent/bookings/' + encodeURIComponent(saved.bookingId)}>Mở chi tiết đặt chỗ</ButtonLink><Button tone="secondary" onClick={() => void copyReference()}>Sao chép mã đặt chỗ</Button><Button tone="secondary" onClick={() => { resetSelectionEvidence(); setSavedCabinOnly(false); setDraft(initialLiveBooking()); setSaved(null); setErrors({}); navigate('/booking-agent/bookings/new'); }}>Bắt đầu đặt chỗ khác</Button></div>{copied && <p role="status">{copied}</p>}<BookingRecord booking={saved}/></RealBookingFrame>;
    if (step > 1 && choicesLoading)
        return <RealBookingFrame><Loading label="Đang kiểm tra thông tin đặt chỗ…"/></RealBookingFrame>;
    if (step > 1 && (cruises.error || cabins.error || !cabinOnly && fares.error))
        return <RealBookingFrame>
    <PageHeader title={labels[step - 1]}/>
    <BookingReadState {...cruises} publicResource={undefined}/>
    <BookingReadState {...cabins} publicResource={undefined}/>
    <BookingReadState {...fares} publicResource={undefined}/>
    <ButtonLink tone="secondary" to={stepPath(1)}>Về bước chọn phòng</ButtonLink>
  </RealBookingFrame>;
    if (!busy && !uncertain && !choicesLoading && !cruises.error && !cabins.error && (cabinOnly || !fares.error)
        && (!requestedCruise || requestedCruise === draft.cruiseId) && step > lastAvailableStep) {
        return <Navigate to={stepPath(lastAvailableStep)} replace/>;
    }
    return <RealBookingFrame><div className={`${styles.stack} ${agentStyles.create}`}>
    
    <header className={styles.heading}><h1 ref={heading} tabIndex={-1}>Tạo đặt chỗ</h1><p>{descriptions[step - 1]}</p></header>
    <nav aria-label="Các bước đặt chỗ"><ol className={styles.steps + ' ' + agentStyles.wizardSteps}>{labels.map((label, index) => <li key={label}><Link to={stepPath(index + 1)} aria-label={`${index + 1}. ${label}`} aria-current={step === index + 1 ? 'step' : undefined} aria-disabled={busy || uncertain || index + 1 > lastAvailableStep || undefined} tabIndex={busy || uncertain || index + 1 > lastAvailableStep ? -1 : undefined} data-complete={index + 1 < step || undefined} onClick={event => { if (busy || uncertain || index + 1 > lastAvailableStep)
        event.preventDefault(); }}><span className={agentStyles.stepLabelFull}>{`${index + 1}. ${label}`}</span><span className={agentStyles.stepLabelShort}>{`${index + 1}. ${shortLabels[index]}`}</span></Link></li>)}</ol></nav>
    {uncertain && (<Notice title="Cần kiểm tra kết quả trước khi gửi lại" tone="warning">Thông tin được giữ nguyên; gửi lại đã khóa để tránh tạo trùng. Tra cứu bằng mã đã nhận hoặc liên hệ nhân viên hỗ trợ.<ButtonLink tone="secondary" to="/booking-agent/bookings/lookup">Tra cứu đặt chỗ</ButtonLink></Notice>)}
    {error && !review && <Notice title="Chưa gửi được đặt chỗ" tone="error">{error}</Notice>}
    {error && allowedPlanRecovery?.cruiseId === draft.cruiseId && <div className={agentStyles.operationButtons} aria-label="Hình thức thanh toán hệ thống cho phép">{allowedPlanRecovery.plans.map(plan => <Button key={plan} tone="secondary" onClick={() => { setDraft(current => ({ ...current, paymentPlan: plan })); setQuoteIntent(null); setError(''); setAllowedPlanRecovery(null) }}>Đổi sang {plans[plan].toLocaleLowerCase('vi')}</Button>)}</div>}
    {quoteUnknown && <Notice title="Chưa nhận được kết quả báo giá">Chưa có mã báo giá để đối chiếu nên chưa thể gửi yêu cầu tiếp. Thông tin đã nhập vẫn được giữ. Vui lòng liên hệ bộ phận hỗ trợ; chưa có đặt chỗ được xác nhận từ bước báo giá này.</Notice>}<form ref={form} noValidate onSubmit={next}><div className={styles.layout + ' ' + agentStyles.wizardLayout}><div className={styles.main}>
      {Object.keys(errors).length > 0 && <Notice title="Vui lòng kiểm tra thông tin" tone="error"><ul>{Object.entries(errors).map(([id, message]) => <li key={id}>{message}</li>)}</ul></Notice>}
      <fieldset disabled={busy || uncertain} className={styles.draftFields}><div className={styles.stack}>
        {step === 1 && <><Panel title="Chuyến khởi hành"><BookingReadState {...cruises} publicResource={undefined}/>{cruises.data?.length === 0 ? <Empty title="Chưa có chuyến đã công bố để đặt"></Empty> : <Field htmlFor="real-booking-cruise" label="Chuyến khởi hành *" error={errors['real-booking-cruise']}><select id="real-booking-cruise" value={draft.cruiseId} aria-invalid={Boolean(errors['real-booking-cruise'])} aria-describedby={errors['real-booking-cruise'] ? 'real-booking-cruise-hint' : undefined} onChange={event => { const id = event.target.value; resetSelectionEvidence(); setDraft(current => ({ ...current, currency: '', cruiseId: id, passengers: current.passengers.map(person => clearV3Addons({ ...person, cabinId: '', tourPackageId: '', cabinSelectionMode: undefined, cabinGroupKey: undefined, farePackageOfferId: undefined, farePackagePriceRevisionId: undefined })) })); setErrors({}); navigate(stepPath(1, id), { replace: true }); }}><option value="">Chọn chuyến có thể đặt chỗ</option>{cruises.data?.map(item => <option key={item.cruiseId} value={item.cruiseId}>{item.cruiseCode} · {item.cruiseName}</option>)}</select></Field>}
          {selected && <RecordFacts entries={[
            ['Tàu', selected.shipName ?? 'Chưa cung cấp'],
            ['Phương án bán', bookingSaleLabels[mode]],
            ['Khởi hành', bookingWhen(selected.departureDatetime)],
            ['Kết thúc', bookingWhen(selected.returnDatetime)],
          ]} />}
        </Panel>
        {draft.cruiseId && selected && mode === 'unverified' && !choicesLoading && <Notice title="Cần xác minh phương án thương mại" tone="warning">Chuyến chưa có đủ dữ liệu về phương án bán hoặc tiền tệ để tiếp tục đặt chỗ.</Notice>}
        {draft.cruiseId && !selected && !cruises.stale && <Notice title="Chuyến hiện không nhận đặt chỗ" tone="warning">Chọn một chuyến đang nhận đặt chỗ trong phạm vi được phân công.</Notice>}
        {draft.cruiseId && <BookingReadState {...cabins} publicResource={undefined}/>}
        {cabinOnly && selected?.shipId && cabins.data && <><CabinOnlyRoomSelection key={draft.cruiseId}
          cabins={cabins.data} shipId={selected.shipId} renderModel={model} onChange={resetSelectionEvidence}/>
          <AgentV3OptionalAddonsSection
            cruiseId={draft.cruiseId}
            passengers={draft.passengers}
            cabins={cabins.data}
            bundles={v3Bundles.data}
            bundlesLoading={v3Bundles.loading}
            bundlesError={v3Bundles.error}
            onRetryBundles={v3Bundles.retry}
            insuranceAddons={v3Insurance.data}
            insuranceLoading={v3Insurance.loading}
            insuranceError={v3Insurance.error}
            onRetryInsurance={v3Insurance.retry}
            errors={errors}
            disabled={busy || uncertain}
            onUpdatePassenger={(pIndex, updater) => {
              resetSelectionEvidence();
              setDraft(current => ({
                ...current,
                passengers: current.passengers.map((p, i) => (i === pIndex ? updater(p) : p)),
              }));
              setErrors({});
            }}
          />
          <Panel title="Giá phòng tạm tính">
            {currentPreview ? <CabinOnlyPricePreview preview={currentPreview} cabins={cabins.data}/> :
              <p>Chọn phòng và số khách để tính giá phòng cả chuyến.</p>}
            {activePreview && <BookingReadState {...preview} publicResource="giá phòng tạm tính" />}
            <Button tone="secondary" disabled={!validRooms || choicesStale || Boolean(activePreview && (preview.loading || preview.refreshing))}
              onClick={() => { if (activePreview) preview.retry(); else setPreviewRequest(roomRequest); }}>
              {currentPreview ? 'Cập nhật giá tạm tính' : 'Tính giá phòng'}
            </Button>
          </Panel></>}
        {!cabinOnly && cabins.data?.length === 0 && <Empty title="Chưa có phòng trống cho chuyến này"></Empty>}{legacyCruiseId && packages.loading && <p role="status">Đang tải gói dịch vụ tùy chọn…</p>}{legacyCruiseId && packages.error && <Notice title="Chưa tải được gói dịch vụ" tone="warning">{<>{packages.error.message} Bạn có thể tiếp tục mà không chọn gói.<Button onClick={packages.retry}>Tải lại gói</Button></>}</Notice>}{(mode === 'legacy' || legacyCabinOnly) && renderShipModel && selected?.shipId && cabins.data && <BookingShipModel key={draft.cruiseId} shipId={selected.shipId} cabins={cabins.data} render={renderShipModel}/>}{!cabinOnly && <BookingReadState {...fares}/>}{mode === 'fare' && fares.data && selected?.shipId && cabins.data ? <CruisePackageCabinSelection key={draft.cruiseId} catalog={fares.data} shipId={selected.shipId} cabins={cabins.data}/> : legacyCabinOnly && !fares.stale ? <Panel title="Phòng cho từng hành khách">
          <p className={styles.helper}>Giá tính theo khách. Có thể chọn cùng phòng nếu còn đủ chỗ.</p>
          <div className={styles.stack}>
            {draft.passengers.map((person, index) => {
              const id = `person-${index}-cabinId`;
              const error = errors[id] ?? errors[`person-${index}-tourPackageId`]
                ?? (person.tourPackageId ? 'Chọn lại phòng để bỏ gói kèm theo.' : undefined);
              return <Field key={id} htmlFor={id} label={person.fullName || `Hành khách ${index + 1}`} error={error}>
                <select id={id} value={person.tourPackageId ? '' : person.cabinId} aria-invalid={Boolean(error)} aria-describedby={error ? id + '-hint' : undefined}
                  onChange={event => {
                    const cabinId = event.target.value;
                    resetSelectionEvidence();
                    setDraft(current => ({ ...current, passengers: current.passengers.map((value, i) => i === index ? {
                      ...value, cabinId, tourPackageId: '', cabinSelectionMode: undefined, cabinGroupKey: undefined, farePackageOfferId: undefined, farePackagePriceRevisionId: undefined,
                    } : value) }));
                    setErrors({});
                  }}>
                  <option value="">Chọn phòng còn chỗ</option>
                  {person.cabinId && !person.tourPackageId && !cabins.data?.some(room => room.cabinId === person.cabinId) &&
                    <option value={person.cabinId} disabled>Phòng đã chọn cần kiểm tra lại</option>}
                  {cabins.data?.map(room => {
                    const selectedSeats = draft.passengers.filter((other, i) => i !== index && other.cabinId === room.cabinId).length;
                    const seats = Math.max(0, room.remainingCapacity - selectedSeats);
                    return <option key={room.cabinId} value={room.cabinId} disabled={!seats && room.cabinId !== person.cabinId}>
                      {room.cabinNumber} · {cabinTypeName(room.cabinType)} · {seats} chỗ
                    </option>;
                  })}
                </select>
              </Field>;
            })}
            <div><Button tone="secondary" onClick={() => {
              resetSelectionEvidence();
              setDraft(current => ({ ...current, passengers: [...current.passengers, blankBookingPerson()] }));
              setErrors({});
            }}>Thêm hành khách</Button></div>
          </div>
        </Panel> : mode === 'legacy' && !fares.stale ? <CabinPassengerFields cabins={cabins.data} packages={packages.data} saleCurrency={draft.currency}/> : null}</>}
        {step === 2 && <><PassengerDetailsFields representativeEmailRequired passengerOrder={passengerOrder}
          cabinSummary={person => {
            const cabin = person.cabinSelectionMode === 'CATEGORY_HOLD' ? 'Giữ chỗ theo hạng'
              : cabins.data?.find(item => item.cabinId === person.cabinId)?.cabinNumber ?? 'Chưa chọn cabin';
            const fare = fares.data?.offers.find(item => item.selection.offerId === person.farePackageOfferId)?.selection.templateName
              ?? packages.data?.find(item => item.id === person.tourPackageId)?.name;
            return fare ? cabin + ' · ' + fare : cabin;
          }}
          onAdd={cabinOnly ? undefined : () => {
            setDraft(current => ({ ...current, passengers: [...current.passengers, blankBookingPerson()] }));
            setErrors({});
            navigate(stepPath(1));
          }}
          onRemove={cabinOnly ? undefined : index => {
            setDraft(current => ({ ...current, passengers: current.passengers.filter((_, i) => i !== index) }));
            setErrors({});
          }} /><Panel title="Hình thức thanh toán"><div className={styles.fields}><p>Tiền tệ đặt chỗ: {draft.currency || 'Đang đối chiếu chính sách giá'}.</p><Field htmlFor="real-booking-plan" label="Hình thức thanh toán" error={errors['real-booking-plan']}><select id="real-booking-plan" aria-invalid={Boolean(errors['real-booking-plan'])} aria-describedby={errors['real-booking-plan'] ? 'real-booking-plan-hint' : undefined} value={draft.paymentPlan} onChange={event => { setQuoteIntent(null); setDraft(current => ({ ...current, paymentPlan: event.target.value as typeof draft.paymentPlan })); }}>{Object.entries(plans).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field></div>{draft.paymentPlan === 'STAGES' && !cabinOnly && <p className={styles.helper}>Ba đợt thanh toán: đặt cọc, thanh toán giữa kỳ và thanh toán phần còn lại theo hợp đồng.</p>}<Field htmlFor="real-booking-notes" label="Ghi chú (tối đa 500 ký tự)" error={errors['real-booking-notes']}><textarea aria-invalid={Boolean(errors['real-booking-notes'])} aria-describedby={errors['real-booking-notes'] ? 'real-booking-notes-hint' : undefined} id="real-booking-notes" maxLength={500} value={draft.notes} onChange={event => setDraft(current => ({ ...current, notes: event.target.value }))}/></Field></Panel></>}
        {step === 3 && <><BookingReadState {...cruises} publicResource={undefined}/><BookingReadState {...cabins} publicResource={undefined}/><Panel title="Kiểm tra toàn bộ đặt chỗ"><div className={styles.sectionHeading}><h2>{selected?.cruiseName ?? 'Chưa chọn chuyến'}</h2></div><p>{bookingWhen(selected?.departureDatetime)} → {bookingWhen(selected?.returnDatetime)} · Giờ Việt Nam</p><ol className={styles.review}>{(passengerOrder ?? draft.passengers.map((_, index) => index)).map(index => { const person = draft.passengers[index]; const offer = fares.data?.offers.find(f => f.selection.offerId === person.farePackageOfferId)?.selection; const docLabel = person.documentType === 'NationalID' ? 'CCCD' : person.documentType === 'Passport' ? 'Hộ chiếu' : person.documentType || 'Chưa chọn loại'; return <li key={index}><strong>{person.fullName || `Hành khách ${index + 1} · Chưa nhập tên`}</strong><p>Phòng: {person.cabinSelectionMode === 'CATEGORY_HOLD' ? 'Giữ nguyên nhóm theo hạng, chọn cabin sau' : cabins.data?.find(cabin => cabin.cabinId === person.cabinId)?.cabinNumber ?? 'Cần kiểm tra lại'}</p>{person.farePackageOfferId && <p>Gói du thuyền: {offer?.templateName ?? 'Cần đối chiếu'} · Hạng {offer?.logicalCategory ? cabinTypeName(offer.logicalCategory) : 'Cần đối chiếu'} </p>}{mode === 'legacy' && (!person.farePackageOfferId || person.tourPackageId) && <p>Gói dịch vụ bổ sung: {person.tourPackageId ? packages.data?.find(pack => pack.id === person.tourPackageId)?.name ?? 'Cần kiểm tra lại' : 'Không chọn'}</p>}<p>Ngày sinh: {bookingBirthDate(person.dateOfBirth)} · Quốc tịch: {person.nationality || 'Chưa cung cấp'}</p><p>Liên hệ: {person.email || 'Không có email'} · {person.phoneNumber || 'Không có số điện thoại'}</p>{person.documentNumber && <p>Giấy tờ: {docLabel} · ••••{person.documentNumber.slice(-4)}</p>}</li>; })}</ol><p>Hình thức: {plans[draft.paymentPlan]} · Tiền tệ yêu cầu: {draft.currency}</p>{draft.notes && <p>Ghi chú: {draft.notes}</p>}<p>Sau khi tạo đặt chỗ, hồ sơ sẽ hiển thị thông tin hợp đồng và nghĩa vụ thanh toán.</p></Panel>{cabinOnly && quoteIntent && <CabinOnlyBookingSummary quote={quoteIntent.quote} paymentPlan={plans[draft.paymentPlan]} priceChanged={priceChanged}/>}</>}
        {step === 3 && quoteIntent && quoteExpired && <Notice title={businessCopy('booking.quote.EXPIRED')} tone="warning">{businessCopy('booking.quote.expiredInstruction')}</Notice>}
        <div className={styles.actions + ' ' + agentStyles.wizardActions}>{step > 1 && <Button tone="secondary" onClick={() => navigate(stepPath(step - 1))}>Quay lại</Button>}<Button type="submit" busy={busy} disabled={busy || uncertain || quoteUnknown || choicesStale || mode === 'unverified'}>{step === 1 ? 'Tiếp tục nhập hành khách' : step === 2 ? 'Kiểm tra đặt chỗ' : quoteIntent && !quoteExpired ? 'Xác nhận tạo đặt chỗ' : quoteExpired ? 'Tính lại báo giá' : 'Tính báo giá và xem tổng tiền'}</Button></div>
      </div></fieldset>
    </div><aside className={agentStyles.draftSummary} aria-label="Đặt chỗ đang soạn">
      <h2>Tóm tắt đặt chỗ</h2>
      <div>
        <strong>{selected ? `${selected.cruiseCode} · ${selected.cruiseName}` : 'Chưa chọn chuyến'}</strong>
      </div>
      <RecordFacts entries={[
        ['Hành khách', `${draft.passengers.length} người`],
        ...(cabinOnly ? [['Phòng đã chọn', String(rooms.filter(room => room.cabinId).length)]] as const : []),
        ...(selected ? [['Khởi hành', bookingWhen(selected.departureDatetime)], ['Tàu', selected.shipName ?? 'Chưa cung cấp']] as const : []),
        ['Thanh toán', draft.currency ? `${plans[draft.paymentPlan]} (${draft.currency})` : 'Đang đối chiếu chính sách giá'],
      ]} />
      {!cabinOnly && selected && draft.passengers.length > 0 && (
        <ul className={agentStyles.draftSummaryList} aria-label="Phân bổ cabin và gói">
          {draft.passengers.map((person, index) => {
            const cabinLabel = person.cabinSelectionMode === 'CATEGORY_HOLD'
              ? 'Giữ theo hạng'
              : cabins.data?.find(c => c.cabinId === person.cabinId)?.cabinNumber
                ? `Cabin ${cabins.data.find(c => c.cabinId === person.cabinId)!.cabinNumber}`
                : 'Chưa chọn cabin';
            const fareLabel = fares.data?.offers.find(f => f.selection.offerId === person.farePackageOfferId)?.selection.templateName
              ?? packages.data?.find(p => p.id === person.tourPackageId)?.name;
            return (
              <li key={index}>
                <span>{person.fullName.trim() || `Hành khách ${index + 1}`}</span>
                <small>{cabinLabel}{fareLabel ? ` · ${fareLabel}` : ''}</small>
              </li>
            );
          })}
        </ul>
      )}
      {!cabinOnly && quoteIntent && (
        <div className={agentStyles.draftQuoteBox} role="region" aria-label="Báo giá hiện tại">
          <div className={agentStyles.draftQuoteTotal}>
            <span>Tổng tiền</span>
            <strong>
              {quoteIntent.quote.totalAmount != null && quoteIntent.quote.currency
                ? bookingMoney(quoteIntent.quote.totalAmount, quoteIntent.quote.currency)
                : 'Chưa cung cấp'}
            </strong>
          </div>
          <div className={agentStyles.draftQuoteMeta}>
            {quoteIntent.quote.depositAmount != null && (
              <span>Đặt cọc: {bookingMoney(quoteIntent.quote.depositAmount, quoteIntent.quote.currency ?? draft.currency)}</span>
            )}
            {quoteIntent.quote.remainingAmount != null && (
              <span>Còn lại: {bookingMoney(quoteIntent.quote.remainingAmount, quoteIntent.quote.currency ?? draft.currency)}</span>
            )}
            <span>
              Hiệu lực đến: {bookingWhen(quoteIntent.quote.expiresAt ?? undefined)}
            </span>
          </div>
          {quoteExpired && <Badge label="Báo giá đã hết hạn" tone="warning" />}
        </div>
      )}
      <ButtonLink tone="text" to={back}>Về danh sách đặt chỗ</ButtonLink>
    </aside></div></form>
  </div>{unsavedGuard.prompt}{review && <Modal title="Xác nhận gửi đặt chỗ" busy={busy} onClose={() => setReview(false)} footer={<><Button tone="secondary" disabled={busy} onClick={() => setReview(false)}>Quay lại kiểm tra</Button><Button disabled={busy || !readyQuote} onClick={() => void submit()}>Gửi đặt chỗ</Button></>}><p>{selected?.cruiseName} · {draft.passengers.length} hành khách · {plans[draft.paymentPlan]}</p>{quoteIntent && <><p>{businessCopy('booking.quote.total')}: {quoteIntent.quote.totalAmount != null && quoteIntent.quote.currency ? bookingMoney(quoteIntent.quote.totalAmount, quoteIntent.quote.currency) : 'Chưa cung cấp'}</p><p>{businessCopy('booking.quote.validUntil')}: {bookingWhen(quoteIntent.quote.expiresAt ?? undefined)} · Giờ Việt Nam</p></>}{quoteExpired && <Notice title={businessCopy('booking.quote.EXPIRED')}>{businessCopy('booking.quote.expiredInstruction')}</Notice>}<p>Kiểm tra thông tin và gửi yêu cầu để nhận mã đặt chỗ cùng lịch thanh toán.</p>{error && <Notice title="Chưa xác nhận được kết quả" tone="error">{error}</Notice>}{uncertain && <Notice title="Kiểm tra kết quả trước khi gửi lại" tone="warning">Đóng hộp thoại để kiểm tra kết quả của yêu cầu đã gửi.</Notice>}</Modal>}</RealBookingFrame>;
}
