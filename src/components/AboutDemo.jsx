import { Info, LayoutDashboard, ShieldAlert, SlidersHorizontal } from 'lucide-react';
import { PROJECT_INFO } from '../config/project';

const WORKFLOW_STEPS = [
  {
    stepLabel: 'STEP 1 – SEND A SAMPLE READING',
    title: 'Simulate Speed Telemetry',
    description:
      'Users select a speed on the Simulator tab and submit the reading to the backend.',
    Icon: SlidersHorizontal,
  },
  {
    stepLabel: 'STEP 2 – VIEW IN MONITORING',
    title: 'Monitor Fleet Readings',
    description:
      'Submitted vehicle speed readings are displayed on the Monitoring tab with their speed, timestamp and status.',
    Icon: LayoutDashboard,
  },
  {
    stepLabel: 'STEP 3 – REVIEW OVERSPEEDING',
    title: 'Inspect Flagged Cases',
    description:
      'Readings exceeding the configured speed limit enter the Review Queue for inspection and approval or rejection.',
    Icon: ShieldAlert,
  },
];

export default function AboutDemo({ projectName = PROJECT_INFO.name, className = '' }) {
  return (
    <section
      className={`about-demo-card${className ? ` ${className}` : ''}`}
      aria-labelledby="about-demo-heading"
    >
      <div className="about-demo-header">
        <div>
          <span className="about-demo-eyebrow">
            <Info size={14} />
            Workflow Overview
          </span>
          <h2 id="about-demo-heading" className="about-demo-heading">
            About This Demo
          </h2>
          <p className="about-demo-project">Project: {projectName}</p>
          <p className="about-demo-desc">
            This demo demonstrates how vehicle speed readings are submitted, monitored and reviewed.
          </p>
        </div>
      </div>

      <div className="about-steps-grid">
        {WORKFLOW_STEPS.map(({ stepLabel, title, description, Icon }) => (
          <article key={stepLabel} className="about-step-box">
            <div className="about-step-top">
              <span className="about-step-badge">{stepLabel}</span>
              <span className="about-step-icon" aria-hidden="true">
                <Icon size={18} />
              </span>
            </div>
            <h3 className="about-step-title">{title}</h3>
            <p className="about-step-text">{description}</p>
          </article>
        ))}
      </div>
    </section>
  );
}
