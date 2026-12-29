import React from 'react';

export const STAGES = [
  'FILED',
  'FIRST_HEARING',
  'EVIDENCE',
  'ARGUMENTS',
  'RESERVED',
  'JUDGMENT',
  'CLOSED',
];

const LABELS = {
  FILED: 'Filed',
  FIRST_HEARING: 'First Hearing',
  EVIDENCE: 'Evidence',
  ARGUMENTS: 'Arguments',
  RESERVED: 'Reserved',
  JUDGMENT: 'Judgment',
  CLOSED: 'Closed',
};

export default function CaseTimeline({ currentStage, onSelectStage, canEdit }) {
  const currentIdx = STAGES.indexOf(currentStage);

  return (
    <div className="timeline">
      {STAGES.map((stage, idx) => {
        const state = idx < currentIdx ? 'done' : idx === currentIdx ? 'current' : '';
        return (
          <div
            key={stage}
            className={`timeline-step ${state}`}
            onClick={() => canEdit && stage !== currentStage && onSelectStage?.(stage)}
            style={{ cursor: canEdit && stage !== currentStage ? 'pointer' : 'default' }}
            title={canEdit ? `Move stage to ${LABELS[stage]}` : LABELS[stage]}
          >
            <div className="timeline-dot">{idx < currentIdx ? '✓' : idx + 1}</div>
            <div className="timeline-label">{LABELS[stage]}</div>
          </div>
        );
      })}
    </div>
  );
}
