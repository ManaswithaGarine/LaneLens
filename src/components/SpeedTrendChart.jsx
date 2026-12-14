const WIDTH = 620;

export default function SpeedTrendChart({ readings = [], speedThreshold, compact = false }) {
  const HEIGHT = compact ? 190 : 250;
  const PAD_LEFT = compact ? 46 : 52;
  const PAD_RIGHT = compact ? 18 : 24;
  const PAD_TOP = compact ? 18 : 24;
  const PAD_BOTTOM = compact ? 38 : 48;

  if (!readings.length) {
    return (
      <div className={`chart-empty${compact ? ' compact' : ''}`}>
        <p>No readings yet. Submit a speed reading to plot it against the limit.</p>
      </div>
    );
  }

  // Latest 12 readings, chronological (oldest -> newest).
  const ordered = [...readings].slice(0, 12).reverse();

  const thresholdValue = Number.isFinite(speedThreshold) ? speedThreshold : 60;
  const rawMax = Math.max(
    thresholdValue + 20,
    ...ordered.map((reading) => Number(reading.speed) || 0),
    80
  );
  const maxSpeed = Math.ceil(rawMax / 10) * 10;

  const plotWidth = WIDTH - PAD_LEFT - PAD_RIGHT;
  const plotHeight = HEIGHT - PAD_TOP - PAD_BOTTOM;

  const yForSpeed = (speed) => {
    const ratio = speed / maxSpeed;
    return PAD_TOP + plotHeight - ratio * plotHeight;
  };

  const xForIndex = (index) => {
    if (ordered.length === 1) {
      return PAD_LEFT + plotWidth / 2;
    }
    return PAD_LEFT + (index / (ordered.length - 1)) * plotWidth;
  };

  const points = ordered.map((item, index) => ({
    ...item,
    x: xForIndex(index),
    y: yForSpeed(Number(item.speed) || 0),
  }));

  const polylinePoints = points.map((point) => `${point.x},${point.y}`).join(' ');
  const thresholdY = yForSpeed(thresholdValue);

  const yTicks = [0, maxSpeed / 4, maxSpeed / 2, (maxSpeed * 3) / 4, maxSpeed].map((value) =>
    Math.round(value)
  );

  return (
    <div className={`chart-wrap${compact ? ' compact' : ''}`}>
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        className="speed-chart"
        role="img"
        aria-label={`Speed trend of the latest ${ordered.length} readings against the ${thresholdValue} km/h limit`}
      >
        {yTicks.map((tick) => {
          const y = yForSpeed(tick);
          return (
            <g key={tick}>
              <line
                x1={PAD_LEFT}
                y1={y}
                x2={WIDTH - PAD_RIGHT}
                y2={y}
                stroke="var(--border-color)"
                strokeWidth="1"
              />
              <text
                x={PAD_LEFT - 8}
                y={y + 3.5}
                textAnchor="end"
                fontSize="10.5"
                fill="var(--text-muted)"
              >
                {tick}
              </text>
            </g>
          );
        })}

        <line
          x1={PAD_LEFT}
          y1={PAD_TOP}
          x2={PAD_LEFT}
          y2={HEIGHT - PAD_BOTTOM}
          stroke="var(--border-strong)"
          strokeWidth="1"
        />
        <line
          x1={PAD_LEFT}
          y1={HEIGHT - PAD_BOTTOM}
          x2={WIDTH - PAD_RIGHT}
          y2={HEIGHT - PAD_BOTTOM}
          stroke="var(--border-strong)"
          strokeWidth="1"
        />

        <text
          x={13}
          y={PAD_TOP + plotHeight / 2}
          textAnchor="middle"
          fontSize="10"
          fontWeight="600"
          fill="var(--text-muted)"
          transform={`rotate(-90 13 ${PAD_TOP + plotHeight / 2})`}
        >
          km/h
        </text>

        {/* Threshold line */}
        <line
          x1={PAD_LEFT}
          y1={thresholdY}
          x2={WIDTH - PAD_RIGHT}
          y2={thresholdY}
          stroke="var(--chart-limit)"
          strokeWidth="1.5"
          strokeDasharray="6 4"
        />
        <text
          x={WIDTH - PAD_RIGHT}
          y={Math.max(11, thresholdY - 5)}
          textAnchor="end"
          fontSize="10"
          fontWeight="600"
          fill="var(--chart-limit)"
        >
          Limit {thresholdValue}
        </text>

        {points.length > 1 && (
          <polyline
            fill="none"
            stroke="var(--accent-primary)"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            points={polylinePoints}
          />
        )}

        {points.map((point, index) => {
          const isOver = point.isOverspeeding;
          return (
            <g key={point.id}>
              <title>
                {`${point.readingId} · ${point.vehicleId} · ${point.speed} km/h · ${
                  isOver ? 'Overspeeding' : 'Within limit'
                }`}
              </title>
              <circle
                cx={point.x}
                cy={point.y}
                r={isOver ? 5.5 : 4.5}
                fill={isOver ? 'var(--danger-text)' : 'var(--accent-primary)'}
                stroke="#ffffff"
                strokeWidth="1.5"
              />
              <text
                x={point.x}
                y={point.y - 9}
                textAnchor="middle"
                fontSize="10"
                fontWeight="600"
                fill={isOver ? 'var(--danger-text)' : 'var(--accent-primary)'}
              >
                {point.speed}
              </text>
              <text
                x={point.x}
                y={HEIGHT - PAD_BOTTOM + 14}
                textAnchor="middle"
                fontSize="9"
                fill="var(--text-muted)"
              >
                {index + 1}
              </text>
            </g>
          );
        })}
      </svg>

      <div className="chart-legend" aria-hidden="true">
        <span className="legend-item">
          <span className="legend-dot legend-dot-normal" /> Within limit
        </span>
        <span className="legend-item">
          <span className="legend-dot legend-dot-over" /> Overspeeding
        </span>
        <span className="legend-item">
          <span className="legend-dash" /> Limit {thresholdValue} km/h
        </span>
      </div>
    </div>
  );
}
