# Architecture

pixel-phone answers the Pixelbar doorbell. See the [overview](index.md#call-flow) for the call state diagram.

## Parts

| Part           | Role                                                                                                                           |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| OpenR intercom | Calls a list of numbers when the doorbell is pressed, and moves on only when a call goes unanswered                            |
| Telnyx         | Owns the number and sends call events to pixel-phone's webhook (Call Control)                                                  |
| pixel-phone    | Tracks the call, flips the Home Assistant switch, tells Pixel, and answers when someone accepts                                |
| Home Assistant | Owns the siren and the button. Turns the siren on and off from the switch, and calls the accept API when the button is pressed |
| Pixel          | Reads call events from a queue, posts the doorbell in Discord with an Answer button, and calls the accept API                  |

## Call flow

pixel-phone sends Telnyx no command until someone accepts ([ADR 0002](adr/0002-answer-only-on-accept.md)). If nobody accepts, the call rings out and OpenR tries the next number.

```mermaid
sequenceDiagram
    autonumber
    participant O as OpenR intercom
    participant T as Telnyx
    participant P as pixel-phone
    participant H as Home Assistant
    participant Q as phone-events queue
    participant X as Pixel (Discord)

    O->>T: calls the doorbell number
    T->>P: webhook call.initiated
    P->>P: save call as ringing (accept window 15 s)
    par ring the space
        P->>H: input_boolean.turn_on (pixel_phone_ringing)
    and tell Pixel
        P->>Q: ringing
        Q-->>X: polled about once a second
        X->>X: post the doorbell with an Answer button
    end

    alt someone accepts in time (button or Discord, first wins)
        H->>P: POST /api/v1/calls/current/accept (button)
        Note over X,P: or Pixel: POST /api/v1/calls/{callId}/accept
        P->>T: answer
        P->>T: play the accept recording
        P->>H: input_boolean.turn_off
        P->>Q: accepted (via, by)
        T->>P: webhook call.playback.ended
        P->>T: hang up
        P->>Q: ended
    else window passes, or the caller hangs up
        P->>H: input_boolean.turn_off
        P->>Q: missed (timeout or caller_hung_up)
        Note over O,T: no command was sent, so the call rings out<br/>and OpenR calls the next number
    end
```

## Closed-recording budget

The `Calls` table holds the closed-recording budget in a separate partition. `CLOSED_MESSAGE_LIMIT` defaults to ten automatic answer attempts per rolling 24 hours across callers and replicas. The call must reserve a slot before answering, so a failed answer or a lost response still counts. The budget is available for future closed-recording playback. The doorbell's accept flow has no quota.

## Decisions

| ADR | Decision |
| --- | --- |
| [0001](adr/0001-typescript-ports-and-adapters.md) | TypeScript, ports and adapters, fastify |
| [0002](adr/0002-answer-only-on-accept.md) | Telnyx Call Control, and we answer only on accept |
| [0003](adr/0003-container-apps.md) | Azure Container Apps, one always-warm replica (amended by #29), public ingress, two environments |
| [0004](adr/0004-call-state-in-table-storage.md) | Call state in Table storage, one call at a time, first accept wins |
| [0005](adr/0005-home-assistant-owns-the-siren.md) | Home Assistant owns the siren |
| [0006](adr/0006-pixel-through-a-storage-queue.md) | Pixel through an Azure Storage Queue |
| [0007](adr/0007-telnyx-config-by-script.md) | Telnyx config by a script, not Terraform |
| [0008](adr/0008-recordings-in-blob-storage.md) | Recordings in our own Blob container |
| [0009](adr/0009-sentry-pino-and-phone-numbers.md) | Sentry and pino; phone numbers aren't treated as private |
| [0010](adr/0010-terraform-bootstrap-and-oidc.md) | Terraform bootstrap and GitHub OIDC |
| [0013](adr/0013-application-settings-in-dotenv.md) | Dotenv owns application settings and Terraform provisions Azure infrastructure |

## Configuration

`src/config.ts` reads and validates the process environment. `just dev` reads `.env`. In Azure, `just config-push <env>` applies the settings in `.env.<env>` and wires credentials through Key Vault. Terraform sets the environment name, ingress port, managed identity and storage resource names when it creates the app. Defaults apply when a setting is unset.

| Variable | Required | Description |
| -------- | -------- | ----------- |
| `PIXEL_PHONE_ENV` | no (`local`) | `local`, `dev` or `prod`. Terraform sets it |
| `PORT` | no (`3000`) | HTTP port. Terraform sets it to match Azure ingress and probes |
| `LOG_LEVEL` | no (`info`) | pino level |
| `PIXEL_PHONE_VERSION`, `PIXEL_PHONE_GIT_SHA` | no | Baked into the image; `/version` reports them |
| `ACCEPT_WINDOW_SECONDS` | no (`15`) | How long after a call arrives it can still be accepted (5–120) |
| `CLOSED_MESSAGE_LIMIT` | no (`10`) | Maximum automatic closed-recording answer attempts per rolling 24 hours (0–250). Zero disables reservations |
| `SPACE_STATE_URL` | no (`https://spacestate.pixelbar.nl/api/v1/state`) | SpaceState API read for the inbound-call metric when Sentry is enabled |
| `TELNYX_API_KEY`, `TELNYX_PUBLIC_KEY` | together | Telnyx Call Control. Without them the webhook answers 503 |
| `HOME_ASSISTANT_URL`, `HOME_ASSISTANT_TOKEN`, `HOME_ASSISTANT_RINGING_ENTITY` | together | Home Assistant. Outside prod the entity must end in `_dev` |
| `API_KEYS_YAML` | no | The accept API's callers |
| `SENTRY_DSN`, `SENTRY_TRACES_SAMPLE_RATE` | no | Sentry |
| `AZURE_CLIENT_ID` | in Azure | The app's managed identity |
| `AZURE_STORAGE_ACCOUNT_NAME` | in dev and prod | Storage for calls, webhook IDs, the queue and recordings |
| `AZURE_STORAGE_CONNECTION_STRING` | local only | `UseDevelopmentStorage=true` for Azurite (`just azurite`). Unset locally: state is kept in memory |
| `PHONE_EVENTS_QUEUE`, `MEDIA_CONTAINER` | no | Queue and blob container names |
| `RECORDING_ACCEPTED` | no (`accepted.mp3`) | The accept recording's blob name in the media container (`.mp3` or `.wav`) |
| `RECORDING_CLOSED` | no | The closed announcement's blob name in the same container (`.mp3` or `.wav`). When set, startup checks that the blob exists |
