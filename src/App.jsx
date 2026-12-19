import { BrowserRouter, Route, Routes } from 'react-router-dom';
import Navbar from './components/Navbar';
import LiveMonitoring from './pages/LiveMonitoring';
import Challans from './pages/Challans';
import Settings from './pages/Settings';
import VideoValidation from './pages/VideoValidation';
import './App.css';

export default function App() {
  return (
    <BrowserRouter>
      <div className="app-shell">
        <Navbar />
        <main className="main-content">
          <Routes>
            <Route path="/" element={<LiveMonitoring />} />
            <Route path="/challans" element={<Challans />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/video-validation" element={<VideoValidation />} />
            <Route path="*" element={<LiveMonitoring />} />
          </Routes>
        </main>
      </div>
    </BrowserRouter>
  );
}
