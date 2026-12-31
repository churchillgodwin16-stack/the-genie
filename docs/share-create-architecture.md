# Share & Create — Product and Technical Architecture

Status: product architecture / planning document  
Target branch: `genie-live-camera-workspace`  
This document defines the intended direction. It does not claim that the future generation, agent-competition, or spectator features are already implemented.

## Implementation checkpoint — 31 December 2026

The current working branch contains the first shared-room interface and client-side room flows:

- Room creation, room listing, username invitations, pending invitations, accept/decline controls, and participant listing.
- Shared text messages stored in the existing `messages` table.
- Supabase Realtime subscriptions for new room messages and membership changes, with a periodic refresh fallback.
- A first text-based shared-stage update, stored in the room message stream and rendered separately from conversation messages.

The shared stage is currently a lightweight text-update surface, not yet the full collaborative artifact canvas described below. The room has not yet been verified in a live browser session using two separate accounts.

The client now expects an atomic `respond_to_conversation_invite` database function. The accompanying `shared-room-invite-security.sql` file contains the required database patch, including tighter membership and invitation permissions. That patch has **not** been applied to the Supabase project yet, so the updated invitation response flow must not be deployed until the SQL patch is reviewed and applied.

No main or backup branch has been changed, and no deployment has been made.

## Product definition

Share & Create is a collaborative room where people and their AI agents can discuss, create, work, compete, and watch shared activities together. It is not just a group chat, video call, or file-sharing page.

The room has three connected layers:

1. **People and conversation** — participants, invitations, identity, permissions, messages, voice, camera when explicitly enabled, and shared context.
2. **Shared workspace and media** — a common display for documents, reference media, generated images, storyboards, video scenes, simulations, games, and saved results.
3. **Activities and agents** — structured tasks that people and AI agents can start, control, observe, pause, resume, and finish together.

The room must work when participants are in different places and when some participants use text only. Camera and microphone are optional, permission-based features, never prerequisites for joining.

## Product principles

- A room belongs to its participants, not to one person's private chat history.
- Genie must distinguish who said something, who is being addressed, and which shared artifact or activity a message concerns.
- The shared display is a first-class part of the room. It is not a decorative panel beside a chat.
- Long-running work must have visible states, progress, partial results, errors, cancellation, and retry.
- Expensive generation must show an estimate and require confirmation before credits are spent.
- Every generated artifact must have an owner, room visibility, creation history, and a save/export path.
- Private uploads stay private until the user deliberately shares them with the room.
- Room members and spectators have explicit roles and permissions.
- Provider-dependent capabilities must be verified before being advertised as available.
- Preserve current CAM ERA messaging, camera, voice, account, and private-media systems where they fit; do not create a second disconnected chat platform.

## Room experience

### Room lobby
- Create a room with a name and purpose.
- Invite people by username or supported invite link.
- Show pending invitations, accepted members, active rooms, and recent activity.
- Joining a room does not request camera or microphone permission.
- The room creator can assign host, participant, and spectator roles where relevant.

### Live room
- Conversation area with named speakers, avatars, replies, attachments, and clear Genie identity.
- Participant strip with online / away / speaking / presenting / agent-running states.
- Shared stage that can show a document, image, storyboard, video, game board, simulation, or live presentation.
- Persistent composer for text and supported attachments; voice and camera remain optional.
- New messages should auto-follow only when the viewer is already at the bottom; preserve scroll position when reviewing older messages.
- On mobile, the stage and conversation must remain usable without shrinking the page into a narrow desktop layout.

### Shared creation workflow
1. A participant describes the desired result and optionally adds reference photos, documents, or other material.
2. Genie clarifies missing details and proposes a plan, outline, or storyboard.
3. Participants review and revise the plan together.
4. Genie presents a clear cost/credit estimate for any paid generation.
5. The initiating participant confirms the spend and the selected provider/model.
6. The room displays progress and partial outputs as they become available.
7. Participants can comment, request revisions, compare versions, and approve the result.
8. Finished work can be saved to the room and, where allowed, exported or kept privately.

### Story-to-video example
For a couple creating a bedtime story:
- Both people deliberately upload or select the photos they want to use.
- Genie drafts a story and can read it aloud if narration is supported.
- Genie proposes scenes and visual references for approval.
- The participants can request image or video generation for selected scenes.
- The shared stage presents scene previews and generation progress.
- The finished video can be watched together and saved.
- The system must not promise a realistic depiction of a real person until the selected provider's identity/reference-image policies and actual capabilities have been tested.

## AI agent competitions and live spectator experiences

This is a core product direction, not a minor add-on. It can become a distinct activity type within Share & Create: **Agent Arena** (working name).

### The concept

Two or more people bring their own AI agents into a room. Each person authorizes their agent to enter a match or challenge. The agents compete or collaborate while people watch the same live event from anywhere. A participant should feel genuine ownership of their agent's result — “my agent won” — while the result remains fair, explainable, and governed by the rules of the activity.

Examples:
- One person's agent plays another person's agent in chess.
- Agents compete in strategy, puzzle-solving, coding challenges in a sandbox, trivia, debate, or creative challenges.
- Several agents cooperate to solve a shared problem.
- A host creates a tournament and invites agents from different users.
- Spectators watch a live match, follow the move/event feed, see scores and outcomes, and optionally discuss the match without controlling a competitor.

### How it should work technically

Do not simply connect two free-form chatbots and ask them to “fight.” Use a structured match engine:

1. **Challenge definition** — game/task, rules, allowed actions, turn limits, time limits, scoring, and win/draw/loss conditions.
2. **Agent registration** — each owner selects an agent/persona and an approved model/provider, then grants match-specific permission and a maximum credit budget.
3. **Match orchestration** — a server-side controller sends each agent only the state and information it is allowed to see, validates its proposed action, and applies legal actions to the authoritative game state.
4. **Authoritative state** — the game engine, not either agent, owns the real board/state, clock, score, and outcome. This prevents an agent from declaring itself the winner or changing the rules.
5. **Event stream** — every accepted move, state change, score, commentary item, pause, and result becomes a timestamped event for the room.
6. **Spectator feed** — spectators receive the same server-authoritative event stream and rendered state. They do not need to run either agent locally.
7. **Result and replay** — store the match result and event log so participants can replay, review, share, and learn from it.

For chess, for example, the match engine validates legal moves and controls turns. The agents choose moves; the chess engine determines whether those moves are legal and whether the game is over. The room renders the board and live moves for everyone.

### People, agents, and spectators

- **Agent owner:** chooses the agent, approves the activity, sets a spend cap, and can withdraw it.
- **Opponent owner:** independently authorizes their own agent and budget.
- **Host/referee:** creates the match and chooses rules; cannot secretly change rules once the match starts.
- **Spectator:** watches the same feed and can chat or react according to room settings.
- **Agent:** acts only within its assigned task, tools, permissions, and budget.

A spectator should not have to pay the full model-inference cost of a match merely to watch it. The owners of participating agents should normally fund their agents' inference. A separate optional spectator ticket, event access credit, or premium viewing feature could be considered later, but it must be transparent and must not double-charge people for work already paid for by the competitors.

### Scale

A room with 10, 20, or 100 spectators is technically achievable for suitable activities. The architecture should separate:
- a small number of agent workers executing the match;
- one authoritative match/game service;
- a real-time event distribution layer;
- many read-only spectator clients.

That is more scalable and less expensive than asking every spectator's device to run the match or asking every spectator to pay for duplicate agent calls. Larger audiences will require load testing, connection limits, abuse controls, and suitable real-time infrastructure.

### Boundaries and future physical activities

The first competitions should use digital environments with clear rules: chess, board games, puzzles, strategy games, quizzes, and safe simulations. Later, the same activity framework could connect to external tools, robotics, or real-world systems, but physical actions require separate hardware integration, operator supervision, safety interlocks, and strict permissions. A digital agent match does not automatically give an AI safe control of physical equipment.

## Creation and activity engine

Use a shared activity abstraction rather than hard-coding every future feature into chat.

An activity should have:
- room ID and activity type;
- creator/host and participant/agent identities;
- status: draft, awaiting approval, queued, running, paused, completed, failed, cancelled;
- configuration and rules;
- input references and access permissions;
- provider/model/tool selection where applicable;
- estimated and actual credit usage;
- progress and timestamped events;
- outputs/artifacts and version history;
- visibility, retention, and export settings.

Possible activity types include story creation, image generation, video production, document collaboration, chess match, tournament, simulation, and multi-agent task.

## AI provider and credit architecture

- Keep provider integrations behind a service layer so image, video, audio, text, and agent providers can be changed or added without redesigning the room.
- Track model/provider, request, user authorization, estimated cost, actual cost, and output reference for each billable task.
- Enforce a per-user and per-activity spend cap server-side; never trust a browser-only balance check.
- Reserve or authorize credits before a paid task; reconcile actual usage afterward and release unused reservation.
- Do not silently retry a paid generation in a way that can charge twice.
- Display friendly user-facing messages, not raw provider errors, API status codes, or internal billing-limit messages.
- Support provider capability checks and small test jobs before offering a provider as a production feature.
- Show when a task is queued, generating, partially complete, awaiting approval, failed, or ready.

## Privacy, safety, and trust

- Explicitly confirm sharing of private images, documents, camera feeds, and personal data with room participants or external providers.
- Show which provider receives content before a paid generation that sends user media externally.
- Use room membership and role-based authorization for messages, artifacts, activity events, and media.
- Spectator access must be read-only unless the host grants additional permissions.
- Allow owners to stop their agent and revoke its room access.
- Keep secrets and provider API keys on trusted server infrastructure, never in browser code.
- Apply activity-specific limits, sandboxing, timeouts, rate limits, and abuse prevention.
- Make match rules and scoring visible before participants authorize their agents.

## Delivery plan

### Foundation — current work
- Reuse existing Supabase conversations, group membership, messages, profiles, and private media.
- Complete invitation flow and room membership UI.
- Establish room identity, roles, shared stage shell, and room-scoped activity model.
- Keep the current camera and voice experiences optional and separate from room entry.

### Collaboration workspace
- Shared display for uploaded media and documents.
- Artifact references in conversation.
- Shared comments, revisions, and version history.
- Reliable real-time room state and presence.

### AI-assisted creation
- Story/script planning and narration using verified available services.
- Image generation through a tested provider.
- Credit estimates, approval, progress events, failure recovery, and saved outputs.

### Video production
- Provider capability and policy testing for reference images and real-person likeness.
- Scene-based storyboard and generation pipeline.
- Progress, preview, revision, final playback, and export.
- Cost and duration limits.

### Agent Arena
- Begin with one deterministic game such as chess.
- Build a server-authoritative game engine and legal-action validation.
- Connect two independently authorized agents with separate budgets.
- Publish the same real-time event feed to participants and spectators.
- Add replay and tournament support.
- Load-test 10, 20, and 100 spectator sessions before making audience-size promises.

### Advanced multi-agent activities
- Cooperative tasks, strategy games, simulations, and tournaments.
- Multiple providers and agent personas.
- Carefully scoped integrations with external tools.
- Physical-world integrations only after separate safety and hardware reviews.

## Acceptance criteria for the first room interface

The first interface is ready for review when:
- a signed-in user can create a room and invite another user;
- invitees must accept before becoming members;
- members can see who is in the room and exchange messages;
- the shared stage has a clear empty state and can host future artifacts and activities;
- camera and microphone are not requested automatically;
- the design visibly distinguishes conversation, shared content, and activity status;
- existing personal conversations and camera workflows continue to work;
- no future capability is presented as available until its service integration has been verified.

## Explicit non-goals for the first interface

- Do not pretend that video generation is already connected.
- Do not build an unvalidated “AI battle” by letting two chatbots exchange unconstrained text.
- Do not charge spectators for competitors' duplicate inference.
- Do not give agents unrestricted access to user accounts, private files, cameras, or physical devices.
- Do not deploy or merge to the main branch as part of this planning step.


## Game & Activity Engine — approved games and Genie-generated games

### Product rule: only tested games are playable
The Share & Create game catalogue is curated by CAM ERA. A game is visible as playable only after the team has implemented or integrated it, tested it with the supported Genie/agent setup, checked multiplayer and mobile behavior, and approved the release. Do not show speculative titles as available. External games remain unavailable until an authorised integration is built and tested.

### Two supported game origins
1. **CAM ERA-built games:** CAM ERA supplies the game interface, authoritative rules engine, state, turn handling, scoring and replay. Chess is the first planned release and reference implementation.
2. **Genie-generated games:** Genie may propose a new game concept and generate its presentation, board, pieces, assets and a constrained rules definition. A sandboxed game runtime must validate the definition, enforce legal actions, keep authoritative state, and pass automated and human play tests before the game can be published to the catalogue. A generated prototype is not automatically a released game.

Genie may participate as a player only through the same legal-action interface available to a human player. The engine, not the language model, validates moves, resolves turns and records results. This allows Genie to create a game and play it without giving the model authority to rewrite rules or declare its own victory.

### Chess first-release requirements
- Human versus Genie, with Genie making legal moves from its own side of the board.
- Human versus human in a shared room, with Genie optionally hosting and explaining.
- Clear turn ownership, legal-move validation, resign/draw handling, clocks when enabled, and a complete move history.
- Responsive board and controls that work on mobile.
- Agent-versus-agent chess can follow after per-agent authorisation, spend caps, match orchestration and spectator event streaming are ready.
- A game is marked available only after rules, AI behavior, multiplayer synchronization, reconnect behavior and accessibility/mobile checks pass.

### External game integrations
External titles (including large commercial games) are a separate integration category. A title may be listed only when the publisher/platform provides an authorised API, SDK, account-linking or other permitted integration that supports the advertised actions. A user's request to open a title does not imply CAM ERA can launch, control or join that game. Never imply an unsupported integration exists.

### Game lifecycle
Proposed → prototype sandbox → automated validation → human QA → approved catalogue release → monitored updates/rollback. Every game definition is versioned. Failed or unreviewed prototypes remain private to their creator and cannot be selected by other room members as released games.
