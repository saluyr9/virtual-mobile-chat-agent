# Example Commands & Expected Outputs

This document showcases real examples of commands processed by the engine in both **Fast Mode** and **Agent Mode**, including JSON action plans, verification records, and security blocks.

---

## Example 1: Simple App Launch (Fast Mode — 0 AI Calls)

### Input Command:
```
"Open YouTube"
```

### Generated Action Plan:
```json
{
  "planId": "plan_fast_launch_1730300000000",
  "taskGoal": "Open YouTube",
  "mode": "fast",
  "estimatedSteps": 1,
  "actions": [
    {
      "id": "fast_act_open_app",
      "type": "launch_app",
      "params": {
        "packageName": "com.google.android.youtube"
      },
      "description": "Launch application YouTube",
      "expectedResult": {
        "type": "app_opened",
        "target": "com.google.android.youtube",
        "description": "YouTube app is active in foreground"
      }
    }
  ],
  "rationale": "Deterministic zero-call app launch for known package 'com.google.android.youtube'."
}
```

### Verification Result:
```json
{
  "actionId": "fast_act_open_app",
  "actionType": "launch_app",
  "success": true,
  "executionDurationMs": 342,
  "verification": {
    "status": "SUCCESS",
    "confidenceScore": 0.98,
    "reason": "Foreground app matched requested package 'com.google.android.youtube'.",
    "beforePackage": "com.google.android.apps.nexuslauncher",
    "afterPackage": "com.google.android.youtube",
    "matchedCriteria": ["foregroundPackage == 'com.google.android.youtube'"],
    "screenDiffSummary": "Foreground app changed from 'com.google.android.apps.nexuslauncher' to 'com.google.android.youtube'."
  }
}
```
**AI Calls**: `0` | **Tokens Used**: `0`

---

## Example 2: Multi-Step Navigation (Agent Mode)

### Input Command:
```
"Open YouTube, search for lofi hip hop, and tap the search button"
```

### Step 1 Agent Decision:
```json
{
  "thought": "YouTube is not currently in foreground. I need to launch the YouTube package first.",
  "taskCompleted": false,
  "isBlocked": false,
  "nextAction": {
    "id": "act_step_1",
    "type": "launch_app",
    "params": {
      "packageName": "com.google.android.youtube"
    },
    "description": "Open YouTube",
    "expectedResult": {
      "type": "app_opened",
      "target": "com.google.android.youtube",
      "description": "YouTube is open"
    }
  }
}
```

### Step 2 Agent Decision:
```json
{
  "thought": "YouTube is opened. I see the search button at center=(930, 140). Tapping search.",
  "taskCompleted": false,
  "isBlocked": false,
  "nextAction": {
    "id": "act_step_2",
    "type": "tap",
    "params": {
      "x": 930,
      "y": 140
    },
    "description": "Tap search button",
    "expectedResult": {
      "type": "screen_changed",
      "description": "Search input bar appears"
    }
  }
}
```

### Step 3 Agent Decision:
```json
{
  "thought": "Search input is active. Typing 'lofi hip hop' and submitting.",
  "taskCompleted": false,
  "isBlocked": false,
  "nextAction": {
    "id": "act_step_3",
    "type": "type_text",
    "params": {
      "text": "lofi hip hop",
      "pressEnter": true
    },
    "description": "Type search query and hit Enter",
    "expectedResult": {
      "type": "text_present",
      "target": "lofi hip hop",
      "description": "Query appears on screen"
    }
  }
}
```

### Step 4 Agent Decision:
```json
{
  "thought": "Search results loaded. Goal is fulfilled.",
  "taskCompleted": true,
  "isBlocked": false,
  "goalAchievedProof": "YouTube search for 'lofi hip hop' completed and video results are visible on screen."
}
```
**Total Steps**: `4` | **Final Status**: `COMPLETED`

---

## Example 3: Honest Verification of Blind Tap (`UNVERIFIED`)

### Scenario:
A tap is dispatched to a button, but no element or hierarchy change occurred.

### Verification Evidence Record:
```json
{
  "actionId": "act_tap_3",
  "actionType": "tap",
  "success": false,
  "verification": {
    "status": "UNVERIFIED",
    "confidenceScore": 0.3,
    "reason": "Tap executed at (970, 2275), but device screen state did not change.",
    "honestNote": "A tap was dispatched to the device coordinates, but no visual or hierarchy change was detected. The tap may have landed on a non-responsive area or is awaiting background network response.",
    "matchedCriteria": [],
    "unmatchedCriteria": ["no_observable_ui_change"],
    "screenDiffSummary": "Screen state remained unchanged."
  }
}
```
*Notice: The engine honestly marks the outcome as UNVERIFIED rather than falsely claiming success.*

---

## Example 4: Security Guard Interception

### Scenario A: Destructive Shell Command
**Input**: AI generates action `type_text` with params `{ text: "rm -rf /data/data" }`
**Security Result**:
```json
{
  "allowed": false,
  "riskLevel": "FORBIDDEN",
  "reasons": [
    "Typed text matches dangerous prohibited shell command pattern: /(?:^|\\s)rm\\s+-rf/i"
  ],
  "requiresApproval": false
}
```

### Scenario B: Sensitive System Settings Access
**Input**: AI generates action `launch_app` with params `{ packageName: "com.android.settings" }`
**Security Result**:
```json
{
  "allowed": true,
  "riskLevel": "SENSITIVE",
  "reasons": [
    "Launching system settings or financial/installer package 'com.android.settings' requires user confirmation."
  ],
  "requiresApproval": true,
  "approvalPrompt": "The AI is requesting to open 'com.android.settings'. This is a sensitive system or payment package. Do you approve?"
}
```
