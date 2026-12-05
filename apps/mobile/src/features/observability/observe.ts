import { Observe } from "expo-observe";

// KCA fork: crash reports never leave the device. Importing expo-observe installs its global
// handler and Observe keeps its configuration across launches, so sending is turned off each start.
Observe.configure({ dispatchingEnabled: false });
