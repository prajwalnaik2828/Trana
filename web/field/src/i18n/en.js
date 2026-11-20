// src/i18n/en.js
// Purpose: English translations for TRANA Field App (English first per Decision 14)
// Owner: Person B

export default {
  app: {
    title: 'TRANA Field',
    tagline: 'Offline-First Disaster Relief Allocation Engine',
    needsHttps: 'This application requires HTTPS for offline security and service workers. Please access via HTTPS or localhost.',
    simulated: 'Demo: simulated data',
    storageWarning: 'Notice: Local storage is disabled or unavailable. Session will be kept in memory only.',
    updateAvailable: 'A new version of TRANA Field is available.',
    reload: 'Reload',
  },
  join: {
    title: 'Join TRANA',
    step1Heading: 'Select your role',
    campLead: 'I am a camp lead',
    volunteer: 'I am a volunteer',
    step2Heading: 'Enter your join code',
    roleSelected: 'Selected role: {role}',
    changeRole: 'Change role',
    codeInputLabel: 'Join Code',
    codeInputPlaceholder: 'e.g. CAMP-A1 or VOL-01',
    button: 'Join',
    submitting: 'Joining...',
    coordinator: 'This code is for the coordinator dashboard, not this app',
    wrongRole: 'This code belongs to a {expectedRole}.',
    switchRole: 'Switch to {expectedRole}',
    noCamp: 'Camp lead code must be assigned to a camp. Please contact your coordinator.',
    invalid: 'Invalid join code. Please check with your coordinator.',
    offline: 'Joining needs a connection once. Try again when you have signal.',
    tryAgain: 'Try again',
    error: 'An error occurred while joining. Please try again.',
  },
  home: {
    hello: 'Hello, {name}',
    role: 'Role: {role}',
    roleCampLead: 'Camp Lead',
    roleVolunteer: 'Volunteer',
    roleCoordinator: 'Coordinator',
    campId: 'Camp ID: {campId}',
    changeCode: 'Change code',
    confirmChangeCode: 'Are you sure you want to change code? This will clear your session on this device.',
    unsentBlock: 'Cannot change code while unsent reports or photos exist. Please sync or clear pending items first.',
  },
};
