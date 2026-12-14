# Live browser integration

Import `useLiveStream` from `./live/useLiveStream.js` in a React screen that needs live data. Pass the visitor token through the `token` option (it is sent only in the `Authorization` header), handle typed `onEvent` events, and provide `poll` to refresh the relevant REST snapshots while SSE is unavailable:

```tsx
const live = useLiveStream({
  token,
  onEvent: (event) => {
    if (event.event === "ride.updated") refreshRide(event.data.ride);
    if (event.event === "capacity.updated") refreshCapacity(event.data);
  },
  poll: async (signal) => {
    const [rides, availability] = await Promise.all([
      fetch("/api/rides", { signal }).then((response) => response.json()),
      fetch(`/api/availability?date=${visitDate}`, { signal }).then((response) => response.json())
    ]);
    setRides(rides.rides);
    setAvailability(availability);
  }
});
```

Mount the hook only while the screen is active; set `enabled: false` to close it. The hook sends its last cursor as `Last-Event-ID`, reconnects with capped exponential backoff, refreshes the supplied snapshots when replay is unavailable, and polls every five seconds by default while disconnected. Include a token-aware `poll` implementation when snapshot endpoints require authentication.
