# CAM ERA

CAM ERA is a camera, communication and creative assistant. Its home dashboard gives people clear ways to see, read, find, understand, calculate, learn, design, remember, keep track, write, communicate, create video and audio, plan, and build with technology. My Space keeps personal contacts, family details, documents and memories organised.

The app currently uses a Supabase-backed conversation service and existing camera, voice, media and messaging features. Capabilities that require additional services (including generated images, video and audio) must be connected and tested before being described as fully available.


## Background push notifications

CAM ERA uses the Web Push standard for background message and friend-request alerts. The app includes an installable web-app manifest and a service worker; Supabase stores each signed-in user's device subscription with row-level security, and the `genie-push` Edge Function sends encrypted VAPID push messages. Database triggers enqueue push delivery after new private messages and pending friend requests.

VAPID keys and the internal database-to-function authentication secret are generated on first signed-in push setup and stored in Supabase Vault. Private message text is not included in lock-screen notification previews. Expired push subscriptions are removed when the push service reports that they are no longer valid.

On iPhone, install CAM ERA from Safari using **Share → Add to Home Screen**, launch the Home Screen app, sign in, then use **Profile → AI notification voice → Enable phone notifications** and allow notifications. iOS web push requires an installed Home Screen web app on iOS 16.4 or later.

When AI notification voice is off, background notifications are silent. When it is on, background notifications use the device's normal alert sound; Genie can speak the read/review offer while CAM ERA is open. A service worker cannot run phone speech synthesis while the app is closed, so it does not speak the alert in the background.
