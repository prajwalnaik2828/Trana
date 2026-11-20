import React, { useState } from 'react';
import StatusBanner from './components/StatusBanner.jsx';
import PhotoTagPicker from './components/PhotoTagPicker.jsx';
import StepperInput from './components/StepperInput.jsx';
import AsOfBadge from './components/AsOfBadge.jsx';

import Join from './screens/Join.jsx';
import Home from './screens/Home.jsx';
import CampReport from './screens/CampReport.jsx';
import Observation from './screens/Observation.jsx';
import Tasks from './screens/Tasks.jsx';
import VerifyTask from './screens/VerifyTask.jsx';
import MapView from './screens/MapView.jsx';
import Outbox from './screens/Outbox.jsx';

/**
 * Application Shell: App
 * Responsibility: Client-side screen switching via state (no router library per constraints).
 * Houses persistent header/status banner and screen navigation for field workers.
 * Owner: Person B
 */
export default function App() {
  const [currentScreen, setCurrentScreen] = useState('Home');

  const screens = {
    Home: <Home />,
    Join: <Join />,
    CampReport: <CampReport />,
    Observation: <Observation />,
    Tasks: <Tasks />,
    VerifyTask: <VerifyTask />,
    MapView: <MapView />,
    Outbox: <Outbox />,
  };

  const navItems = [
    'Home',
    'Join',
    'CampReport',
    'Observation',
    'Tasks',
    'VerifyTask',
    'MapView',
    'Outbox',
  ];

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <header className="bg-sky-700 text-white p-4 shadow">
        <h1 className="text-xl font-bold tracking-tight">TRANA Field App</h1>
        <p className="text-xs text-sky-100">Offline-First Disaster Relief Allocation Engine</p>
      </header>

      <StatusBanner />

      {/* Screen Navigation Selector (state-based, no external router) */}
      <nav className="p-2 bg-white border-b flex flex-wrap gap-1">
        {navItems.map((screenName) => (
          <button
            key={screenName}
            onClick={() => setCurrentScreen(screenName)}
            className={`px-3 py-1 text-xs rounded font-medium transition ${
              currentScreen === screenName
                ? 'bg-sky-600 text-white'
                : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
            }`}
          >
            {screenName}
          </button>
        ))}
      </nav>

      {/* Main Screen Content */}
      <main className="flex-1 p-4 max-w-xl w-full mx-auto space-y-4">
        {screens[currentScreen]}

        {/* Demo component showcase */}
        <section className="mt-8 pt-4 border-t border-gray-200">
          <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-2">
            Components Preview
          </h3>
          <div className="space-y-2">
            <PhotoTagPicker />
            <StepperInput />
            <div>
              <AsOfBadge />
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
