/**
 * Overview Screen.
 * Main operations overview: interactive map on the left, camp details & live event feed on the right, replay control in footer.
 * Owner: Person C (Command).
 */

import React from 'react';
import MapPanel from '../components/MapPanel.jsx';
import CampPanel from '../components/CampPanel.jsx';
import EventFeed from '../components/EventFeed.jsx';
import ReplayControl from '../components/ReplayControl.jsx';

export default function Overview({
  camps = [],
  depots = [],
  roadsState = [],
  tasks = [],
  events = [],
  selectedCamp = null,
  onSelectCamp,
  lastEventTime = null,
}) {
  return (
    <div className="flex flex-col gap-3 h-[calc(100vh-80px)]">
      {/* Main Content: Map (Left) + Side Panel (Right) */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-3 min-h-0">
        {/* Left Column: Map */}
        <div className="lg:col-span-7 xl:col-span-8 h-full flex flex-col">
          <MapPanel
            camps={camps}
            depots={depots}
            roadsState={roadsState}
            tasks={tasks}
            events={events}
            selectedCampId={selectedCamp?.camp_id}
            onSelectCamp={onSelectCamp}
          />
        </div>

        {/* Right Column: Camp Details & Live Event Feed */}
        <div className="lg:col-span-5 xl:col-span-4 flex flex-col gap-3 h-full overflow-hidden">
          <div className="shrink-0">
            <CampPanel camp={selectedCamp} onClose={() => onSelectCamp(null)} />
          </div>
          <div className="flex-1 min-h-0">
            <EventFeed events={events} />
          </div>
        </div>
      </div>

      {/* Footer: Replay Runner Controller / Info */}
      <div className="shrink-0">
        <ReplayControl eventCount={events.length} lastEventTime={lastEventTime} />
      </div>
    </div>
  );
}
