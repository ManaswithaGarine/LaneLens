import { useCallback, useEffect, useState } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import Navbar from './components/Navbar';
import Dashboard from './pages/Dashboard';
import DemoControls from './pages/DemoControls';
import ReviewQueue from './pages/ReviewQueue';
import { fetchReadingStats } from './services/readingService';
import './App.css';

export default function App() {
  const [pendingReviewCount, setPendingReviewCount] = useState(0);

  const syncPendingCount = useCallback(async () => {
    try {
      const stats = await fetchReadingStats();
      setPendingReviewCount(stats.pendingReview || 0);
    } catch {
      // Page-level components display explicit backend errors when unreachable.
    }
  }, []);

  useEffect(() => {
    syncPendingCount();
  }, [syncPendingCount]);

  return (
    <BrowserRouter>
      <div className="app-shell">
        <Navbar pendingReviewCount={pendingReviewCount} />
        <main className="main-content">
          <Routes>
            <Route path="/" element={<Dashboard onStatsSync={setPendingReviewCount} />} />
            <Route
              path="/demo-controls"
              element={<DemoControls onReadingSubmitted={syncPendingCount} />}
            />
            <Route
              path="/review-queue"
              element={<ReviewQueue onQueueUpdated={setPendingReviewCount} />}
            />
          </Routes>
        </main>
      </div>
    </BrowserRouter>
  );
}
