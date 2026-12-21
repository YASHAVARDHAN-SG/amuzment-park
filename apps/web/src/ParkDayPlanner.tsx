import { useEffect, useMemo, useRef, useState } from "react";
import { useRive, useStateMachineInput } from "@rive-app/react-webgl2";
import type { Ride } from "./types";

type RidePreference = "quick" | "family" | "thrill";

interface ParkDayPlannerProps {
  rides: Ride[];
  loading: boolean;
  onSelectRide: (rideId: string) => void;
}

const riveVehicleUrl = "https://cdn.rive.app/animations/vehicles.riv";

export default function ParkDayPlanner({ rides, loading, onSelectRide }: ParkDayPlannerProps) {
  const [preference, setPreference] = useState<RidePreference>("quick");
  const [showPlan, setShowPlan] = useState(false);
  const [playSignal, setPlaySignal] = useState(0);
  const [riveLoadFailed, setRiveLoadFailed] = useState(false);
  const lastPlaySignal = useRef(playSignal);
  const { rive, RiveComponent } = useRive({
    src: riveVehicleUrl,
    stateMachine: "bumpy",
    autoplay: true,
    onLoadError: () => setRiveLoadFailed(true)
  });
  const bump = useStateMachineInput(rive, "bumpy", "bump");

  const recommendations = useMemo(() => {
    let available = rides.filter((ride) => ride.status === "open");
    if (preference === "family") {
      available = available.filter((ride) =>
        ride.category.toLowerCase().includes("family") ||
        ride.minimum_height_cm === null ||
        ride.minimum_height_cm <= 100
      );
    } else if (preference === "thrill") {
      available = available.filter((ride) => ride.category.toLowerCase().includes("thrill"));
    }

    return available
      .sort((left, right) => left.estimated_wait_mins - right.estimated_wait_mins)
      .slice(0, 3);
  }, [preference, rides]);

  useEffect(() => {
    if (playSignal === lastPlaySignal.current || !bump) return;
    lastPlaySignal.current = playSignal;
    bump.fire();
  }, [bump, playSignal]);

  function showRecommendations(): void {
    setShowPlan(true);
    if (recommendations.length > 0) setPlaySignal((signal) => signal + 1);
  }

  return (
    <section className="day-planner" aria-labelledby="day-planner-title">
      <div className="day-planner-main">
        <p className="eyebrow">YOUR DAY, BETTER PLANNED</p>
        <h3 id="day-planner-title">Find your first stop.</h3>
        <p className="day-planner-intro">Choose what matters most. We’ll use live ride status and wait times to suggest where to start.</p>
        <div className="planner-preferences" role="group" aria-label="Choose a ride preference">
          <button type="button" aria-pressed={preference === "quick"} onClick={() => { setPreference("quick"); setShowPlan(false); }}>Shortest waits</button>
          <button type="button" aria-pressed={preference === "family"} onClick={() => { setPreference("family"); setShowPlan(false); }}>Family-friendly</button>
          <button type="button" aria-pressed={preference === "thrill"} onClick={() => { setPreference("thrill"); setShowPlan(false); }}>Big thrills</button>
        </div>
        <button className="button button-dark planner-submit" type="button" disabled={loading || rides.length === 0} onClick={showRecommendations}>
          {loading ? "Getting live ride info…" : "Build my first-stop plan"} <span aria-hidden="true">→</span>
        </button>
        {showPlan && (
          <div className="planner-results" aria-live="polite">
            {recommendations.length > 0 ? (
              <>
                <p className="planner-results-heading">A good place to begin</p>
                <ol>
                  {recommendations.map((ride, index) => (
                    <li key={ride.id}>
                      <span className="planner-rank">{String(index + 1).padStart(2, "0")}</span>
                      <span className="planner-ride-name">{ride.name}<small>{ride.category} · {ride.estimated_wait_mins} min wait</small></span>
                      <button type="button" onClick={() => onSelectRide(ride.id)} aria-label={`View ${ride.name} on the park map`}>Map →</button>
                    </li>
                  ))}
                </ol>
              </>
            ) : (
              <p className="planner-empty">
                {rides.some((ride) => ride.status === "open")
                  ? "No open rides match this choice right now. Try another preference."
                  : "No rides are currently open. Check back for live park updates."}
              </p>
            )}
          </div>
        )}
        {!loading && rides.length === 0 && (
          <p className="planner-connection-note">Live suggestions need park data. Start the API and connect the database to use the planner.</p>
        )}
      </div>
      <div className={`planner-shuttle ${riveLoadFailed ? "unavailable" : ""}`}>
        {riveLoadFailed ? (
          <span role="status">The shuttle animation needs an internet connection. Your ride planner still works.</span>
        ) : (
          <>
            <RiveComponent className="planner-shuttle-canvas" aria-label="Animated park shuttle" />
            <span className="planner-shuttle-caption">Your little route guide</span>
          </>
        )}
      </div>
    </section>
  );
}
