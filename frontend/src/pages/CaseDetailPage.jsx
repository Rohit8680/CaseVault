import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  AlertTriangle,
  Download,
  Eye,
  EyeOff,
  FilePlus2,
  Layers,
  Receipt,
  Upload,
} from 'lucide-react';
import { api, getErrorMessage } from '../api/axiosClient.js';
import { useAuth } from '../auth/AuthContext.jsx';
import CaseTimeline from '../components/CaseTimeline.jsx';
import {
  formatBytes,
  formatCategory,
  formatDateTime,
  formatInrFromPaise,
  triggerBlobDownload,
} from '../utils/format.js';

const DOC_TYPES = ['PLEADING', 'AFFIDAVIT', 'EVIDENCE', 'ORDER', 'NOTICE', 'VAKALATNAMA', 'BRIEF', 'DRAFT', 'OTHER'];

export default function CaseDetailPage() {
  const { caseId } = useParams();
  const { user } = useAuth();
  const tz = user?.firm?.defaultTimezone || 'Asia/Kolkata';
  const isAdmin = user?.role === 'FIRM_ADMIN';
  const isClient = user?.role === 'CLIENT';
  const isJunior = user?.role === 'JUNIOR_ADVOCATE';

  const [tab, setTab] = useState('overview');
  const [caseDoc, setCaseDoc] = useState(null);
  const [hearings, setHearings] = useState([]);
  const [documents, setDocuments] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [milestones, setMilestones] = useState([]);
  const [team, setTeam] = useState([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Upload & Brief Pack state
  const [newDoc, setNewDoc] = useState({ title: '', docType: 'PLEADING', uploadNote: '', file: null });
  const [versionUpload, setVersionUpload] = useState({ docId: '', uploadNote: '', file: null });
  const [selectedPackVersions, setSelectedPackVersions] = useState([]);
  const [newHearing, setNewHearing] = useState({ scheduledStartAt: '', durationMinutes: 60, purpose: '', courtroom: '' });
  const [newTask, setNewTask] = useState({ title: '', assignedTo: '', dueAt: '', priority: 'MEDIUM' });
  const [newMilestone, setNewMilestone] = useState({ title: '', amountInr: '' });
  const [memberForm, setMemberForm] = useState({ assignedJuniorIds: [], clientIds: [] });

  const loadAll = async () => {
    setError('');
    try {
      const [cRes, hRes, dRes] = await Promise.all([
        api.get(`/cases/${caseId}`),
        api.get('/hearings', { params: { caseId } }),
        api.get(`/cases/${caseId}/documents`),
      ]);
      setCaseDoc(cRes.data.case);
      setMemberForm({
        assignedJuniorIds: (cRes.data.case.assignedJuniorIds || []).map((u) => u._id || u),
        clientIds: (cRes.data.case.clientIds || []).map((u) => u._id || u),
      });
      setHearings(hRes.data.hearings || []);
      setDocuments(dRes.data.documents || []);

      if (!isClient) {
        const [tRes, teamRes] = await Promise.all([
          api.get('/tasks', { params: { caseId } }),
          api.get('/firm/team'),
        ]);
        setTasks(tRes.data.tasks || []);
        setTeam(teamRes.data.members || []);
      }
      if (!isJunior) {
        const mRes = await api.get(`/cases/${caseId}/milestones`);
        setMilestones(mRes.data.milestones || []);
      }
    } catch (err) {
      setError(getErrorMessage(err));
    }
  };

  useEffect(() => {
    loadAll();
  }, [caseId]);

  const handleStageChange = async (stage) => {
    try {
      await api.patch(`/cases/${caseId}/stage`, { stage, note: `Moved to ${stage}` });
      setNotice(`Stage updated to ${stage}`);
      loadAll();
    } catch (err) {
      setError(getErrorMessage(err));
    }
  };

  const handleUploadNewDoc = async (e) => {
    e.preventDefault();
    if (!newDoc.file) return;
    setError('');
    try {
      const fd = new FormData();
      fd.append('title', newDoc.title);
      fd.append('docType', newDoc.docType);
      fd.append('uploadNote', newDoc.uploadNote);
      fd.append('file', newDoc.file);
      await api.post(`/cases/${caseId}/documents`, fd);
      setNewDoc({ title: '', docType: 'PLEADING', uploadNote: '', file: null });
      setNotice('Document uploaded & validated via Core Java PDF Engine (v1 starts hidden from client).');
      loadAll();
    } catch (err) {
      setError(getErrorMessage(err));
    }
  };

  const handleUploadVersion = async (e) => {
    e.preventDefault();
    if (!versionUpload.file || !versionUpload.docId) return;
    setError('');
    try {
      const fd = new FormData();
      fd.append('uploadNote', versionUpload.uploadNote);
      fd.append('file', versionUpload.file);
      await api.post(`/documents/${versionUpload.docId}/versions`, fd);
      setVersionUpload({ docId: '', uploadNote: '', file: null });
      setNotice('New version uploaded (defaults to internal draft — not shared with client).');
      loadAll();
    } catch (err) {
      setError(getErrorMessage(err));
    }
  };

  const toggleVisibility = async (docId, versionId, nextVisible) => {
    try {
      await api.patch(`/documents/${docId}/versions/${versionId}/visibility`, { isClientVisible: nextVisible });
      loadAll();
    } catch (err) {
      setError(getErrorMessage(err));
    }
  };

  const downloadVersion = async (docId, versionId, filename) => {
    try {
      const { data } = await api.post(`/documents/${docId}/versions/${versionId}/download-token`);
      const fileRes = await api.get(data.downloadUrl.replace(/^\/api\/v1/, ''), { responseType: 'blob' });
      triggerBlobDownload(fileRes.data, filename || 'document.pdf');
    } catch (err) {
      setError(getErrorMessage(err));
    }
  };

  const togglePackVersion = (versionId) => {
    setSelectedPackVersions((prev) =>
      prev.includes(versionId) ? prev.filter((id) => id !== versionId) : [...prev, versionId],
    );
  };

  const generateBriefPack = async () => {
    if (selectedPackVersions.length === 0) return;
    setError('');
    try {
      const res = await api.post(
        `/cases/${caseId}/brief-pack`,
        { versionIds: selectedPackVersions, preparedFor: 'Courtroom Hearing' },
        { responseType: 'blob' },
      );
      triggerBlobDownload(res.data, `brief-pack-${caseDoc.caseNumber}.pdf`);
      setNotice(`Courtroom Brief Pack merged (${res.headers['x-page-count'] || '?'} pages).`);
    } catch (err) {
      setError(getErrorMessage(err));
    }
  };

  const handleAddHearing = async (e) => {
    e.preventDefault();
    try {
      const { data } = await api.post(`/cases/${caseId}/hearings`, {
        scheduledStartAt: new Date(newHearing.scheduledStartAt).toISOString(),
        durationMinutes: Number(newHearing.durationMinutes),
        purpose: newHearing.purpose,
        courtroom: newHearing.courtroom,
      });
      setNewHearing({ scheduledStartAt: '', durationMinutes: 60, purpose: '', courtroom: '' });
      setNotice(
        data.clashes?.length
          ? `Hearing added WITH CLASH WARNING (${data.clashes.length} overlapping hearing)!`
          : 'Hearing scheduled cleanly.',
      );
      loadAll();
    } catch (err) {
      setError(getErrorMessage(err));
    }
  };

  const handleAddTask = async (e) => {
    e.preventDefault();
    try {
      await api.post(`/cases/${caseId}/tasks`, {
        ...newTask,
        dueAt: new Date(newTask.dueAt).toISOString(),
      });
      setNewTask({ title: '', assignedTo: '', dueAt: '', priority: 'MEDIUM' });
      setNotice('Task assigned.');
      loadAll();
    } catch (err) {
      setError(getErrorMessage(err));
    }
  };

  const handleAddMilestone = async (e) => {
    e.preventDefault();
    try {
      await api.post(`/cases/${caseId}/milestones`, {
        title: newMilestone.title,
        amountPaise: Math.round(Number(newMilestone.amountInr) * 100),
      });
      setNewMilestone({ title: '', amountInr: '' });
      setNotice('Fee milestone created.');
      loadAll();
    } catch (err) {
      setError(getErrorMessage(err));
    }
  };

  const initiatePaymentOrder = async (milestoneId, milestoneTitle) => {
    setError('');
    try {
      const { data } = await api.post(
        `/billing/milestones/${milestoneId}/order`,
        {},
        { headers: { 'Idempotency-Key': crypto.randomUUID() } },
      );
      if (data.order.mock || !window.Razorpay) {
        setNotice(
          `Razorpay Order ${data.order.id} created (${formatInrFromPaise(data.order.amount)}). ` +
            'Mock mode active — milestone turns PAID only after verified webhook.',
        );
        loadAll();
        return;
      }

      const rzp = new window.Razorpay({
        key: data.order.keyId,
        amount: data.order.amount,
        currency: data.order.currency,
        name: user?.firm?.name || 'CaseVault',
        description: `${caseDoc?.caseNumber || ''} — ${milestoneTitle || 'Fee Milestone'}`,
        order_id: data.order.id,
        prefill: { name: user?.name || '', email: user?.email || '' },
        handler: () => {
          // Never mark PAID from frontend callback — wait for signed Razorpay webhook to settle DB!
          setNotice('Payment submitted to Razorpay! Verifying webhook & generating receipt...');
          setTimeout(() => loadAll(), 2500);
        },
      });
      rzp.open();
    } catch (err) {
      setError(getErrorMessage(err));
    }
  };

  const downloadReceipt = async (milestoneId, receiptNumber) => {
    try {
      const res = await api.get(`/billing/milestones/${milestoneId}/receipt`, { responseType: 'blob' });
      triggerBlobDownload(res.data, `receipt-${receiptNumber || milestoneId}.pdf`);
    } catch (err) {
      setError(getErrorMessage(err));
    }
  };

  const toggleMemberId = (field, uid) => {
    setMemberForm((prev) => ({
      ...prev,
      [field]: prev[field].includes(uid) ? prev[field].filter((x) => x !== uid) : [...prev[field], uid],
    }));
  };

  const saveCaseMembers = async () => {
    setError('');
    try {
      await api.patch(`/cases/${caseId}/members`, memberForm);
      setNotice('Case members updated.');
      loadAll();
    } catch (err) {
      setError(getErrorMessage(err));
    }
  };

  if (!caseDoc) return <div style={{ color: '#64748b' }}>{error || 'Loading case...'}</div>;

  return (
    <div>
      <div className="page-header">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span className="badge badge-blue">{caseDoc.caseNumber}</span>
            <span className="badge badge-slate">{formatCategory(caseDoc.category)}</span>
            {caseDoc.matterType && <span className="badge badge-amber">{caseDoc.matterType}</span>}
            <span className="badge badge-green">{caseDoc.stage}</span>
          </div>
          <h1 className="page-title" style={{ marginTop: 8 }}>{caseDoc.title}</h1>
          <p className="page-subtitle">
            {caseDoc.courtName} {caseDoc.courtroom ? `(${caseDoc.courtroom})` : ''} • vs. {caseDoc.oppositeParty}
          </p>
        </div>
      </div>

      {error && <div className="alert alert-red">{error}</div>}
      {notice && <div className="alert alert-green">{notice}</div>}

      <div className="card" style={{ marginBottom: 18 }}>
        <div style={{ fontSize: 12, fontWeight: 700, color: '#64748b', marginBottom: 8 }}>
          CASE STAGE TIMELINE {isAdmin && '(Click a stage to advance/update)'}
        </div>
        <CaseTimeline currentStage={caseDoc.stage} canEdit={isAdmin} onSelectStage={handleStageChange} />
      </div>

      <div className="tabs">
        <button className={`tab-btn ${tab === 'overview' ? 'active' : ''}`} onClick={() => setTab('overview')}>Overview</button>
        <button className={`tab-btn ${tab === 'hearings' ? 'active' : ''}`} onClick={() => setTab('hearings')}>Hearings ({hearings.length})</button>
        <button className={`tab-btn ${tab === 'documents' ? 'active' : ''}`} onClick={() => setTab('documents')}>Documents ({documents.length})</button>
        {!isClient && <button className={`tab-btn ${tab === 'tasks' ? 'active' : ''}`} onClick={() => setTab('tasks')}>Tasks ({tasks.length})</button>}
        {!isJunior && <button className={`tab-btn ${tab === 'billing' ? 'active' : ''}`} onClick={() => setTab('billing')}>Billing ({milestones.length})</button>}
      </div>

      {tab === 'overview' && (
        <div className="card">
          <div
            style={{
              background: '#f8fafc',
              border: '1px solid #e2e8f0',
              borderRadius: 10,
              padding: 16,
              marginBottom: 18,
            }}
          >
            <div style={{ fontSize: 12, fontWeight: 700, color: '#1d4ed8', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 8 }}>
              What This Case Is About
            </div>
            <div className="form-grid" style={{ marginBottom: 10 }}>
              <div><strong>Case Nature / Matter:</strong> {caseDoc.matterType || formatCategory(caseDoc.category)}</div>
              <div><strong>Category:</strong> {formatCategory(caseDoc.category)}</div>
              <div><strong>Applicable Acts / Sections:</strong> {caseDoc.applicableSections || 'Not specified'}</div>
              <div><strong>Opposite Party:</strong> {caseDoc.oppositeParty}</div>
            </div>
            <div style={{ fontSize: 14, color: '#334155', lineHeight: 1.6 }}>
              <strong>Facts & Summary:</strong> {caseDoc.description || 'No summary provided.'}
            </div>
          </div>

          <div className="form-grid">
            <div><strong>Judge:</strong> {caseDoc.judgeName || '-'}</div>
            <div><strong>Lead Advocate:</strong> {caseDoc.leadAdvocateId?.name || '-'}</div>
            <div><strong>Next Hearing:</strong> {formatDateTime(caseDoc.nextHearingAt, tz)}</div>
            <div><strong>Filed On:</strong> {formatDateTime(caseDoc.filedAt, tz)}</div>
          </div>
          {caseDoc.conflictAcknowledged?.status === 'WARNED_OVERRIDDEN' && (
            <div className="alert alert-amber" style={{ marginTop: 16 }}>
              <AlertTriangle size={17} />
              <div>
                <strong>Conflict Warning Overridden:</strong> {caseDoc.conflictAcknowledged.reason}
              </div>
            </div>
          )}

          {isAdmin && (
            <div style={{ marginTop: 20, paddingTop: 16, borderTop: '1px solid #e2e8f0' }}>
              <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 10 }}>
                Manage Case Access (Assign Clients & Junior Advocates)
              </div>
              <div className="form-grid">
                <div>
                  <div style={{ fontSize: 12, fontWeight: 600, color: '#64748b', marginBottom: 6 }}>Clients</div>
                  {team.filter((m) => m.role === 'CLIENT' && m.status === 'ACTIVE').map((m) => (
                    <label key={m._id} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, marginBottom: 4 }}>
                      <input
                        type="checkbox"
                        checked={memberForm.clientIds.includes(m._id)}
                        onChange={() => toggleMemberId('clientIds', m._id)}
                      />
                      {m.name} ({m.email})
                    </label>
                  ))}
                </div>
                <div>
                  <div style={{ fontSize: 12, fontWeight: 600, color: '#64748b', marginBottom: 6 }}>Junior Advocates</div>
                  {team.filter((m) => m.role === 'JUNIOR_ADVOCATE' && m.status === 'ACTIVE').map((m) => (
                    <label key={m._id} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, marginBottom: 4 }}>
                      <input
                        type="checkbox"
                        checked={memberForm.assignedJuniorIds.includes(m._id)}
                        onChange={() => toggleMemberId('assignedJuniorIds', m._id)}
                      />
                      {m.name} ({m.email})
                    </label>
                  ))}
                </div>
              </div>
              <button className="btn btn-secondary btn-sm" style={{ marginTop: 10 }} onClick={saveCaseMembers}>
                Save Case Access
              </button>
            </div>
          )}
        </div>
      )}

      {tab === 'hearings' && (
        <div style={{ display: 'grid', gap: 16 }}>
          {!isClient && (
            <form onSubmit={handleAddHearing} className="card">
              <h3 style={{ marginTop: 0, fontSize: 15 }}>Schedule Hearing</h3>
              <div className="form-grid">
                <div className="field">
                  <label>Start Date & Time (Local)</label>
                  <input className="input" type="datetime-local" value={newHearing.scheduledStartAt} onChange={(e) => setNewHearing({ ...newHearing, scheduledStartAt: e.target.value })} required />
                </div>
                <div className="field">
                  <label>Duration (minutes)</label>
                  <input className="input" type="number" min={15} max={480} value={newHearing.durationMinutes} onChange={(e) => setNewHearing({ ...newHearing, durationMinutes: e.target.value })} required />
                </div>
                <div className="field">
                  <label>Courtroom</label>
                  <input className="input" value={newHearing.courtroom} onChange={(e) => setNewHearing({ ...newHearing, courtroom: e.target.value })} />
                </div>
                <div className="field">
                  <label>Purpose</label>
                  <input className="input" value={newHearing.purpose} onChange={(e) => setNewHearing({ ...newHearing, purpose: e.target.value })} required />
                </div>
              </div>
              <button className="btn btn-primary btn-sm" style={{ marginTop: 12 }}>Schedule Hearing</button>
            </form>
          )}

          <div className="card table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Date & Time ({tz})</th>
                  <th>Court</th>
                  <th>Purpose</th>
                  <th>Status</th>
                  {!isClient && <th>Clash</th>}
                </tr>
              </thead>
              <tbody>
                {hearings.map((h) => (
                  <tr key={h._id}>
                    <td>{formatDateTime(h.scheduledStartAt, tz)}</td>
                    <td>{h.courtName} {h.courtroom ? `(${h.courtroom})` : ''}</td>
                    <td>
                      <div>{h.purpose}</div>
                      {h.outcomeSummary && <div style={{ fontSize: 12, color: '#475569' }}>{h.outcomeSummary}</div>}
                    </td>
                    <td><span className="badge badge-slate">{h.status}</span></td>
                    {!isClient && (
                      <td>
                        {h.clashWarning?.hasClash ? <span className="badge badge-red">CLASH</span> : <span className="badge badge-green">Clear</span>}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'documents' && (
        <div style={{ display: 'grid', gap: 16 }}>
          {!isClient && (
            <div className="form-grid">
              <form onSubmit={handleUploadNewDoc} className="card">
                <h3 style={{ marginTop: 0, fontSize: 15, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Upload size={16} /> Upload New Document (v1)
                </h3>
                <div style={{ display: 'grid', gap: 10 }}>
                  <input className="input" placeholder="Document Title" value={newDoc.title} onChange={(e) => setNewDoc({ ...newDoc, title: e.target.value })} required />
                  <select className="select" value={newDoc.docType} onChange={(e) => setNewDoc({ ...newDoc, docType: e.target.value })}>
                    {DOC_TYPES.map((dt) => <option key={dt} value={dt}>{dt}</option>)}
                  </select>
                  <input className="input" placeholder="Upload note (optional)" value={newDoc.uploadNote} onChange={(e) => setNewDoc({ ...newDoc, uploadNote: e.target.value })} />
                  <input type="file" accept="application/pdf" onChange={(e) => setNewDoc({ ...newDoc, file: e.target.files?.[0] || null })} required />
                  <button className="btn btn-primary btn-sm">Validate (%PDF-) & Upload</button>
                </div>
              </form>

              <div className="card" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                <div>
                  <h3 style={{ marginTop: 0, fontSize: 15, display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Layers size={16} /> Courtroom Brief Pack Merger
                  </h3>
                  <p style={{ fontSize: 13, color: '#64748b' }}>
                    Select document versions below in order to merge into a single PDF with Cover Page, Table of Contents, page numbers & watermark via Core Java Engine.
                  </p>
                </div>
                <button
                  className="btn btn-primary"
                  disabled={selectedPackVersions.length === 0}
                  onClick={generateBriefPack}
                >
                  Generate Brief Pack ({selectedPackVersions.length} selected)
                </button>
              </div>
            </div>
          )}

          {documents.map((doc) => (
            <div key={doc._id} className="card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
                <div>
                  <span className="badge badge-slate" style={{ marginRight: 8 }}>{doc.docType}</span>
                  <strong style={{ fontSize: 15.5 }}>{doc.title}</strong>
                </div>
                {!isClient && (
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() => setVersionUpload({ docId: doc._id, uploadNote: '', file: null })}
                  >
                    <FilePlus2 size={14} /> Upload New Version
                  </button>
                )}
              </div>

              {versionUpload.docId === doc._id && (
                <form onSubmit={handleUploadVersion} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12, padding: 10, background: '#f8fafc', borderRadius: 8 }}>
                  <input className="input" style={{ flex: 1, minWidth: 180 }} placeholder="Version note" value={versionUpload.uploadNote} onChange={(e) => setVersionUpload({ ...versionUpload, uploadNote: e.target.value })} />
                  <input type="file" accept="application/pdf" onChange={(e) => setVersionUpload({ ...versionUpload, file: e.target.files?.[0] || null })} required />
                  <button className="btn btn-primary btn-sm">Upload v{(doc.latestVersionNumber || 0) + 1}</button>
                </form>
              )}

              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      {!isClient && <th>Pack</th>}
                      <th>Ver</th>
                      <th>File & SHA-256</th>
                      <th>Pages / Size</th>
                      <th>Client Visibility</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {doc.versions.map((v) => (
                      <tr key={v._id}>
                        {!isClient && (
                          <td>
                            <input
                              type="checkbox"
                              checked={selectedPackVersions.includes(v._id)}
                              onChange={() => togglePackVersion(v._id)}
                            />
                          </td>
                        )}
                        <td><strong>v{v.versionNumber}</strong></td>
                        <td>
                          <div>{v.originalFileName}</div>
                          <div className="mono" style={{ color: '#64748b', fontSize: 11 }}>{v.sha256Hex.slice(0, 20)}...</div>
                        </td>
                        <td>{v.pageCount}p • {formatBytes(v.sizeBytes)}</td>
                        <td>
                          {v.isClientVisible ? (
                            <span className="badge badge-green">Client Visible</span>
                          ) : (
                            <span className="badge badge-amber">Internal Draft</span>
                          )}
                        </td>
                        <td style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          <button
                            className="btn btn-secondary btn-sm"
                            onClick={() => downloadVersion(doc._id, v._id, v.originalFileName)}
                          >
                            <Download size={13} /> Download
                          </button>
                          {isAdmin && (
                            <button
                              className="btn btn-secondary btn-sm"
                              onClick={() => toggleVisibility(doc._id, v._id, !v.isClientVisible)}
                            >
                              {v.isClientVisible ? <><EyeOff size={13} /> Hide</> : <><Eye size={13} /> Share</>}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'tasks' && !isClient && (
        <div style={{ display: 'grid', gap: 16 }}>
          {isAdmin && (
            <form onSubmit={handleAddTask} className="card">
              <h3 style={{ marginTop: 0, fontSize: 15 }}>Assign Deadline Task</h3>
              <div className="form-grid">
                <input className="input" placeholder="Task title" value={newTask.title} onChange={(e) => setNewTask({ ...newTask, title: e.target.value })} required />
                <select className="select" value={newTask.assignedTo} onChange={(e) => setNewTask({ ...newTask, assignedTo: e.target.value })} required>
                  <option value="">Select advocate...</option>
                  {team.filter((m) => m.role !== 'CLIENT' && m.status === 'ACTIVE').map((m) => (
                    <option key={m._id} value={m._id}>{m.name} ({m.role})</option>
                  ))}
                </select>
                <input className="input" type="datetime-local" value={newTask.dueAt} onChange={(e) => setNewTask({ ...newTask, dueAt: e.target.value })} required />
                <select className="select" value={newTask.priority} onChange={(e) => setNewTask({ ...newTask, priority: e.target.value })}>
                  <option value="LOW">LOW</option>
                  <option value="MEDIUM">MEDIUM</option>
                  <option value="HIGH">HIGH</option>
                  <option value="URGENT">URGENT</option>
                </select>
              </div>
              <button className="btn btn-primary btn-sm" style={{ marginTop: 10 }}>Assign Task</button>
            </form>
          )}

          <div className="card table-wrap">
            <table>
              <thead>
                <tr><th>Task</th><th>Assignee</th><th>Due ({tz})</th><th>Status</th><th>Escalation</th></tr>
              </thead>
              <tbody>
                {tasks.map((t) => (
                  <tr key={t._id}>
                    <td><strong>{t.title}</strong></td>
                    <td>{t.assignedTo?.name}</td>
                    <td>{formatDateTime(t.dueAt, tz)}</td>
                    <td><span className="badge badge-blue">{t.status}</span></td>
                    <td>{t.isEscalated ? <span className="badge badge-red">ESCALATED</span> : '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'billing' && !isJunior && (
        <div style={{ display: 'grid', gap: 16 }}>
          {isAdmin && (
            <form onSubmit={handleAddMilestone} className="card" style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
              <div className="field" style={{ flex: 2, minWidth: 200 }}>
                <label>Milestone Title</label>
                <input className="input" value={newMilestone.title} onChange={(e) => setNewMilestone({ ...newMilestone, title: e.target.value })} required />
              </div>
              <div className="field" style={{ flex: 1, minWidth: 140 }}>
                <label>Amount (INR)</label>
                <input className="input" type="number" min={1} step="0.01" value={newMilestone.amountInr} onChange={(e) => setNewMilestone({ ...newMilestone, amountInr: e.target.value })} required />
              </div>
              <button className="btn btn-primary">Add Milestone</button>
            </form>
          )}

          <div className="card table-wrap">
            <table>
              <thead>
                <tr><th>Milestone</th><th>Amount</th><th>Status</th><th>Receipt</th><th>Action</th></tr>
              </thead>
              <tbody>
                {milestones.map((m) => (
                  <tr key={m._id}>
                    <td><strong>{m.title}</strong></td>
                    <td>{formatInrFromPaise(m.amountPaise)}</td>
                    <td>
                      <span className={`badge ${m.status === 'PAID' ? 'badge-green' : m.status === 'PAYMENT_PENDING' ? 'badge-blue' : 'badge-amber'}`}>
                        {m.status}
                      </span>
                    </td>
                    <td>{m.receiptNumber || '-'}</td>
                    <td>
                      {m.status === 'PAID' ? (
                        <button className="btn btn-secondary btn-sm" onClick={() => downloadReceipt(m._id, m.receiptNumber)}>
                          <Receipt size={14} /> Receipt PDF
                        </button>
                      ) : m.status !== 'CANCELLED' ? (
                        <button className="btn btn-primary btn-sm" onClick={() => initiatePaymentOrder(m._id, m.title)}>
                          Pay via Razorpay
                        </button>
                      ) : '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
