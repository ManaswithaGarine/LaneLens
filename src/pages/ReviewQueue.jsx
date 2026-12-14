import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Printer,
  RefreshCw,
  XCircle,
} from 'lucide-react';
import { fetchReviewQueue, submitReviewDecision } from '../services/readingService';
import { PROJECT_INFO } from '../config/project';

const FILTERS = [
  { label: 'Pending', value: 'Pending Review' },
  { label: 'All', value: 'All' },
  { label: 'Approved', value: 'Approved' },
  { label: 'Rejected', value: 'Rejected' },
];

function statusMeta(status) {
  switch (status) {
    case 'Pending Review':
      return { label: 'Pending', className: 'status-pending-review' };
    case 'Approved':
      return { label: 'Approved', className: 'status-approved' };
    case 'Rejected':
      return { label: 'Rejected', className: 'status-rejected' };
    case 'Normal':
      return { label: 'Within limit', className: 'status-normal' };
    default:
      return { label: status, className: 'status-rejected' };
  }
}

function formatDateTime(iso) {
  return new Date(iso).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function ReviewQueue({ onQueueUpdated }) {
  const [searchParams] = useSearchParams();
  const caseParam = searchParams.get('case');
  const requestedCaseId = Number(caseParam) || null;

  const [cases, setCases] = useState([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [speedThreshold, setSpeedThreshold] = useState(null);
  const [statusFilter, setStatusFilter] = useState(requestedCaseId ? 'All' : 'Pending Review');
  const [selectedId, setSelectedId] = useState(requestedCaseId);
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(true);
  const [processingId, setProcessingId] = useState(null);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);

  const loadQueue = useCallback(
    async (filter) => {
      setLoading(true);
      setError(null);
      try {
        const data = await fetchReviewQueue(filter);
        setCases(data.cases || []);
        setPendingCount(data.pendingCount ?? 0);
        setSpeedThreshold(data.speedThreshold ?? null);
        if (onQueueUpdated) {
          onQueueUpdated(data.pendingCount ?? 0);
        }
      } catch (err) {
        setError(err.message || 'Failed to load the review queue.');
      } finally {
        setLoading(false);
      }
    },
    [onQueueUpdated]
  );

  useEffect(() => {
    loadQueue(statusFilter);
  }, [statusFilter, loadQueue]);

  // Deep link support: /review-queue?case=<id> should select that case even if
  // the user is already on the page (e.g. following another "Review" link).
  useEffect(() => {
    const linkedId = Number(caseParam);
    if (Number.isInteger(linkedId) && linkedId > 0) {
      setStatusFilter('All');
      setSelectedId(linkedId);
    }
  }, [caseParam]);

  useEffect(() => {
    setSelectedId((current) => {
      if (!cases.length) {
        // Keep a deep-linked case id while the queue is still loading.
        return current ?? null;
      }
      if (current && cases.some((item) => item.id === current)) {
        return current;
      }
      return cases[0].id;
    });
  }, [cases]);

  const selectedCase = useMemo(
    () => cases.find((item) => item.id === selectedId) || null,
    [cases, selectedId]
  );

  useEffect(() => {
    setNotes(selectedCase?.reviewNotes || '');
  }, [selectedCase?.id, selectedCase?.reviewNotes]);

  const appliedLimit =
    speedThreshold !== null && speedThreshold !== undefined
      ? `${speedThreshold} km/h`
      : 'not available';

  let heroSub = 'Current demo threshold not available';
  if (selectedCase && speedThreshold !== null && speedThreshold !== undefined) {
    const excess = selectedCase.speed - speedThreshold;
    heroSub =
      excess > 0
        ? `${excess} km/h over the current demo threshold (${speedThreshold} km/h)`
        : `At or below the current demo threshold (${speedThreshold} km/h)`;
  }

  async function handleDecision(decision) {
    if (!selectedCase || processingId !== null) {
      return;
    }

    setProcessingId(selectedCase.id);
    setError(null);
    setNotice(null);

    try {
      const trimmedNotes = notes.trim();
      const result = await submitReviewDecision(selectedCase.id, {
        decision,
        ...(trimmedNotes ? { notes: trimmedNotes } : {}),
      });
      setNotice(result.message);

      // Show all cases so the just-decided case (and any challan) stays visible.
      setStatusFilter('All');
      await loadQueue('All');
      setSelectedId(selectedCase.id);
    } catch (err) {
      setError(err.message || 'Failed to update review case.');
    } finally {
      setProcessingId(null);
    }
  }

  const isPending = selectedCase?.status === 'Pending Review';
  const isApproved = selectedCase?.status === 'Approved';
  const hasChallan = Boolean(selectedCase?.challanId);
  const isProcessing = processingId !== null;

  return (
    <div className="stack-lg">
      <header className="page-header">
        <div className="page-header-main">
          <div className="title-row">
            <h1 className="page-title">Review Queue</h1>
            <span className="title-meta tabular-nums">{pendingCount} pending</span>
          </div>
        </div>

        <div className="header-actions">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => loadQueue(statusFilter)}
            disabled={loading}
          >
            <RefreshCw size={15} className={loading ? 'spinner' : ''} aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </div>
      </header>

      {error && (
        <div className="alert alert-error" role="alert">
          <AlertCircle size={18} aria-hidden="true" />
          <div className="alert-body">{error}</div>
          <button
            type="button"
            className="btn btn-secondary btn-small"
            onClick={() => loadQueue(statusFilter)}
          >
            Retry
          </button>
        </div>
      )}

      {notice && (
        <div className="alert alert-success" role="status">
          <CheckCircle2 size={18} aria-hidden="true" />
          <div className="alert-body">{notice}</div>
        </div>
      )}

      <div className="workspace">
        <section className="card case-list-card" aria-label="Review cases">
          <div className="card-header">
            <div>
              <h2 className="card-title">Cases</h2>
              <p className="card-subtitle">Overspeeding readings</p>
            </div>
          </div>

          <div className="filter-tabs" role="group" aria-label="Filter cases">
            {FILTERS.map((filter) => (
              <button
                key={filter.value}
                type="button"
                className={`filter-tab${statusFilter === filter.value ? ' active' : ''}`}
                aria-pressed={statusFilter === filter.value}
                onClick={() => setStatusFilter(filter.value)}
              >
                {filter.label}
              </button>
            ))}
          </div>

          {loading ? (
            <div className="empty-state compact">
              <Loader2 size={22} className="spinner" aria-hidden="true" />
              <p>Loading cases…</p>
            </div>
          ) : cases.length === 0 ? (
            <div className="empty-state compact">
              <h3>No cases in this view</h3>
              <p>
                {statusFilter === 'Pending Review'
                  ? 'Submit a reading above the limit to create a case.'
                  : 'No cases match this filter.'}
              </p>
              {statusFilter === 'Pending Review' && (
                <Link to="/demo-controls" className="btn btn-primary btn-small">
                  Open Simulator
                </Link>
              )}
            </div>
          ) : (
            <ul className="case-list">
              {cases.map((item) => {
                const meta = statusMeta(item.status);
                const isSelected = item.id === selectedId;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      className={`case-row${isSelected ? ' selected' : ''}`}
                      onClick={() => setSelectedId(item.id)}
                      aria-pressed={isSelected}
                    >
                      <span className="case-row-top">
                        <span className="case-code tabular-nums">{item.readingId}</span>
                        <span className={`status-badge ${meta.className}`}>{meta.label}</span>
                      </span>
                      <span className="case-row-meta">
                        <span className="tabular-nums">{item.vehicleId}</span>
                        <span className="tabular-nums case-row-speed">{item.speed} km/h</span>
                      </span>
                      {item.challanId && (
                        <span className="case-row-challan tabular-nums">{item.challanId}</span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {selectedCase ? (
          <section className="card case-detail" aria-label="Case details">
            <div className="case-detail-top">
              <div>
                <span className="case-kicker tabular-nums">
                  Reading {selectedCase.readingId}
                </span>
                <div className="case-hero">
                  <span
                    className={`hero-speed tabular-nums${
                      selectedCase.isOverspeeding ? ' over' : ''
                    }`}
                  >
                    {selectedCase.speed}
                  </span>
                  <span className="hero-unit">km/h</span>
                </div>
                <p className="hero-sub tabular-nums">{heroSub}</p>
              </div>
              <div className="case-top-actions">
                <span className={`status-badge ${statusMeta(selectedCase.status).className}`}>
                  {statusMeta(selectedCase.status).label}
                </span>
                {isApproved && hasChallan && (
                  <a href="#demo-challan" className="row-action no-print">
                    View challan
                  </a>
                )}
              </div>
            </div>

            <dl className="detail-grid">
              <div className="detail-field">
                <dt>Reading ID</dt>
                <dd className="tabular-nums">{selectedCase.readingId}</dd>
              </div>
              <div className="detail-field">
                <dt>Vehicle</dt>
                <dd className="tabular-nums">{selectedCase.vehicleId}</dd>
              </div>
              <div className="detail-field">
                <dt>Timestamp</dt>
                <dd className="tabular-nums">{formatDateTime(selectedCase.timestamp)}</dd>
              </div>
              <div className="detail-field">
                <dt>Source</dt>
                <dd>Simulator</dd>
              </div>
              <div className="detail-field">
                <dt>Current demo threshold</dt>
                <dd className="tabular-nums">{appliedLimit}</dd>
              </div>
              <div className="detail-field">
                <dt>Reviewed</dt>
                <dd className="tabular-nums">
                  {selectedCase.reviewedAt
                    ? formatDateTime(selectedCase.reviewedAt)
                    : 'Not reviewed yet'}
                </dd>
              </div>
            </dl>

            {isPending && (
              <div className="review-block">
                <label className="field-label" htmlFor="review-notes">
                  Review notes (optional)
                </label>
                <textarea
                  id="review-notes"
                  className="textarea-input"
                  rows={2}
                  placeholder="Add context for this decision…"
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  disabled={isProcessing}
                />
                <div className="decision-actions">
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => handleDecision('Approved')}
                    disabled={isProcessing}
                  >
                    <CheckCircle2 size={15} aria-hidden="true" />
                    <span>{isProcessing ? 'Saving…' : 'Approve & issue challan'}</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger"
                    onClick={() => handleDecision('Rejected')}
                    disabled={isProcessing}
                  >
                    <XCircle size={15} aria-hidden="true" />
                    <span>{isProcessing ? 'Saving…' : 'Reject case'}</span>
                  </button>
                </div>
              </div>
            )}

            {!isPending && selectedCase.reviewNotes && (
              <div className="saved-notes">
                <div className="field-label">Saved review notes</div>
                <p>{selectedCase.reviewNotes}</p>
              </div>
            )}

            {isApproved && !hasChallan && (
              <div className="legacy-note">
                <p>
                  This approval predates challan generation. Generate its demo challan to complete
                  the record.
                </p>
                <button
                  type="button"
                  className="btn btn-primary btn-small"
                  onClick={() => handleDecision('Approved')}
                  disabled={isProcessing}
                >
                  <CheckCircle2 size={14} aria-hidden="true" />
                  <span>{isProcessing ? 'Generating…' : 'Generate demo challan'}</span>
                </button>
              </div>
            )}

            {selectedCase.status === 'Rejected' && (
              <div className="legacy-note">
                <p>Rejected cases do not generate a demo challan.</p>
              </div>
            )}

            {isApproved && hasChallan && (
              <section className="challan-card print-area" id="demo-challan" aria-label="Demo challan">
                <div className="challan-header">
                  <div>
                    <span className="challan-brand">{PROJECT_INFO.shortName}</span>
                    <span className="challan-eyebrow">Demo Challan</span>
                    <h3 className="challan-id tabular-nums">{selectedCase.challanId}</h3>
                    <p className="challan-note">
                      Fictional demo document · not a real enforcement notice.
                    </p>
                  </div>
                  <button
                    type="button"
                    className="btn btn-secondary btn-small no-print"
                    onClick={() => window.print()}
                  >
                    <Printer size={14} aria-hidden="true" />
                    <span>Print</span>
                  </button>
                </div>

                <dl className="challan-grid">
                  <div className="challan-field">
                    <dt>Vehicle</dt>
                    <dd className="tabular-nums">{selectedCase.vehicleId}</dd>
                  </div>
                  <div className="challan-field">
                    <dt>Recorded speed</dt>
                    <dd className="tabular-nums">{selectedCase.speed} km/h</dd>
                  </div>
                  <div className="challan-field">
                    <dt>Timestamp</dt>
                    <dd className="tabular-nums">{formatDateTime(selectedCase.timestamp)}</dd>
                  </div>
                  <div className="challan-field">
                    <dt>Current demo threshold</dt>
                    <dd className="tabular-nums">{appliedLimit}</dd>
                  </div>
                  <div className="challan-field">
                    <dt>Reading ID</dt>
                    <dd className="tabular-nums">{selectedCase.readingId}</dd>
                  </div>
                </dl>
              </section>
            )}
          </section>
        ) : (
          <section className="card case-detail">
            <div className="empty-state">
              <h3>Select a case</h3>
              <p>Choose a case from the list to inspect its reading and review decision.</p>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
