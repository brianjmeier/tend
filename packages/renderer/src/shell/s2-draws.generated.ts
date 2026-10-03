
export const S2_DRAWS = {
  "workers": {
    "summary": {
      "live": 7,
      "resting": 1,
      "returned": 1,
      "pending": 0,
      "failed": 0,
      "departed": 0,
      "archived": 0,
      "migratedConversations": 0
    },
    "groups": [
      {
        "head": {
          "kind": "frontline",
          "sessionId": "w-extract",
          "slot": "s-extract",
          "goal": "Extract Sprint Grooming Action Items"
        },
        "members": [
          {
            "slot": "s-extract",
            "sessionId": "w-extract",
            "role": "frontline",
            "depth": 0,
            "status": "running",
            "goal": "Extract Sprint Grooming Action Items"
          },
          {
            "slot": "s-spike",
            "sessionId": "c-spike",
            "role": "background",
            "depth": 1,
            "status": "returned",
            "goal": "spike worker"
          },
          {
            "slot": "s-deadline",
            "sessionId": "c-deadline",
            "role": "background",
            "depth": 1,
            "status": "running",
            "goal": "deadline worker"
          },
          {
            "slot": "s-rank",
            "sessionId": "c-rank",
            "role": "background",
            "depth": 1,
            "status": "running",
            "goal": "rank worker"
          }
        ]
      },
      {
        "head": {
          "kind": "frontline",
          "sessionId": "w-previews",
          "slot": "s-previews",
          "goal": "Previews V2 Prototyping Reuse Grooming"
        },
        "members": [
          {
            "slot": "s-previews",
            "sessionId": "w-previews",
            "role": "frontline",
            "depth": 0,
            "status": "running",
            "goal": "Previews V2 Prototyping Reuse Grooming"
          }
        ]
      },
      {
        "head": {
          "kind": "frontline",
          "sessionId": "w-assess",
          "slot": "s-assess",
          "goal": "Assess Deadline Notifications Ticket Scope"
        },
        "members": [
          {
            "slot": "s-assess",
            "sessionId": "w-assess",
            "role": "frontline",
            "depth": 0,
            "status": "running",
            "goal": "Assess Deadline Notifications Ticket Scope"
          }
        ]
      },
      {
        "head": {
          "kind": "frontline",
          "sessionId": "w-simplify",
          "slot": "s-simplify",
          "goal": "Simplify Deep-Linked Comment Selection"
        },
        "members": [
          {
            "slot": "s-simplify",
            "sessionId": "w-simplify",
            "role": "frontline",
            "depth": 0,
            "status": "running",
            "goal": "Simplify Deep-Linked Comment Selection"
          }
        ]
      },
      {
        "head": {
          "kind": "frontline",
          "sessionId": "w-demo",
          "slot": "s-demo",
          "goal": "Demo Deep-Link Comment Selection Improvement"
        },
        "members": [
          {
            "slot": "s-demo",
            "sessionId": "w-demo",
            "role": "frontline",
            "depth": 0,
            "status": "running",
            "goal": "Demo Deep-Link Comment Selection Improvement"
          }
        ]
      },
      {
        "head": {
          "kind": "frontline",
          "sessionId": "w-invest",
          "slot": "s-invest",
          "goal": "Investigate Missing Tend Workers"
        },
        "members": [
          {
            "slot": "s-invest",
            "sessionId": "w-invest",
            "role": "frontline",
            "depth": 0,
            "status": "resting",
            "goal": "Investigate Missing Tend Workers"
          }
        ]
      }
    ],
    "workers": [
      {
        "slot": "s-demo",
        "sessionId": "w-demo",
        "role": "frontline",
        "origin": {
          "kind": "user"
        },
        "supervisor": null,
        "root": "s-demo",
        "depth": 0,
        "goal": "Demo Deep-Link Comment Selection Improvement",
        "state": "running",
        "workspace": {
          "mode": "isolated",
          "cwd": "/home/brian/tend/s-demo",
          "repository": "monorepo",
          "branch": "brian/the-4725"
        },
        "createdAt": "2026-09-03T07:00:00.000Z"
      },
      {
        "slot": "s-simplify",
        "sessionId": "w-simplify",
        "role": "frontline",
        "origin": {
          "kind": "user"
        },
        "supervisor": null,
        "root": "s-simplify",
        "depth": 0,
        "goal": "Simplify Deep-Linked Comment Selection",
        "state": "running",
        "workspace": {
          "mode": "isolated",
          "cwd": "/home/brian/tend/s-simplify",
          "repository": "monorepo",
          "branch": "main"
        },
        "createdAt": "2026-09-03T09:00:00.000Z"
      },
      {
        "slot": "s-extract",
        "sessionId": "w-extract",
        "role": "frontline",
        "origin": {
          "kind": "user"
        },
        "supervisor": null,
        "root": "s-extract",
        "depth": 0,
        "goal": "Extract Sprint Grooming Action Items",
        "state": "running",
        "workspace": {
          "mode": "isolated",
          "cwd": "/home/brian/tend/s-extract",
          "repository": "monorepo",
          "branch": "main"
        },
        "createdAt": "2026-09-03T10:00:00.000Z"
      },
      {
        "slot": "s-rank",
        "sessionId": "c-rank",
        "role": "background",
        "origin": {
          "kind": "user"
        },
        "supervisor": "w-extract",
        "root": "s-extract",
        "depth": 1,
        "goal": "rank worker",
        "state": "running",
        "workspace": {
          "mode": "isolated",
          "cwd": "/home/brian/tend/s-rank",
          "repository": "monorepo",
          "branch": "main"
        },
        "createdAt": "2026-09-03T11:46:00.000Z"
      },
      {
        "slot": "s-deadline",
        "sessionId": "c-deadline",
        "role": "background",
        "origin": {
          "kind": "user"
        },
        "supervisor": "w-extract",
        "root": "s-extract",
        "depth": 1,
        "goal": "deadline worker",
        "state": "running",
        "workspace": {
          "mode": "isolated",
          "cwd": "/home/brian/tend/s-deadline",
          "repository": "monorepo",
          "branch": "main"
        },
        "createdAt": "2026-09-03T11:19:00.000Z"
      },
      {
        "slot": "s-spike",
        "sessionId": "c-spike",
        "role": "background",
        "origin": {
          "kind": "user"
        },
        "supervisor": "w-extract",
        "root": "s-extract",
        "depth": 1,
        "goal": "spike worker",
        "state": "returned",
        "workspace": {
          "mode": "isolated",
          "cwd": "/home/brian/tend/s-spike",
          "repository": "monorepo",
          "branch": "main"
        },
        "createdAt": "2026-09-03T08:00:00.000Z",
        "outcome": {
          "at": "2026-09-03T09:00:00.000Z",
          "summary": "the SIGTERM test went green · 2 files · report folded above"
        }
      },
      {
        "slot": "s-previews",
        "sessionId": "w-previews",
        "role": "frontline",
        "origin": {
          "kind": "user"
        },
        "supervisor": null,
        "root": "s-previews",
        "depth": 0,
        "goal": "Previews V2 Prototyping Reuse Grooming",
        "state": "running",
        "workspace": {
          "mode": "isolated",
          "cwd": "/home/brian/tend/s-previews",
          "repository": "monorepo",
          "branch": "main"
        },
        "createdAt": "2026-09-03T11:46:00.000Z"
      },
      {
        "slot": "s-assess",
        "sessionId": "w-assess",
        "role": "frontline",
        "origin": {
          "kind": "user"
        },
        "supervisor": null,
        "root": "s-assess",
        "depth": 0,
        "goal": "Assess Deadline Notifications Ticket Scope",
        "state": "running",
        "workspace": {
          "mode": "isolated",
          "cwd": "/home/brian/tend/s-assess",
          "repository": "monorepo",
          "branch": "main"
        },
        "createdAt": "2026-09-03T11:19:00.000Z"
      },
      {
        "slot": "s-invest",
        "sessionId": "w-invest",
        "role": "frontline",
        "origin": {
          "kind": "user"
        },
        "supervisor": null,
        "root": "s-invest",
        "depth": 0,
        "goal": "Investigate Missing Tend Workers",
        "state": "resting",
        "workspace": {
          "mode": "isolated",
          "cwd": "/home/brian/tend/s-invest",
          "repository": "monorepo",
          "branch": "main"
        },
        "createdAt": "2026-08-31T12:00:00.000Z"
      }
    ],
    "ungrouped": [],
    "cleanupFailures": []
  },
  "prs": {
    "yourCall": [],
    "reviewing": [],
    "fixing": [
      {
        "stack": null,
        "region": "fixing",
        "rowKind": "fix",
        "pr": 3268,
        "url": "https://github.com/example-org/monorepo/pull/3268",
        "title": "fix(dashboard): select deep-linked comment card",
        "head": {
          "author": "brianjmeier",
          "initials": "BR",
          "waitingHours": 6
        },
        "glance": {
          "dot": "live",
          "word": "fixing",
          "verb": {
            "kind": "open",
            "label": "Open"
          },
          "tone": "positive"
        },
        "steps": [
          {
            "id": "ci",
            "label": "CI",
            "state": "hollow",
            "facts": [
              {
                "text": "✓ green at head",
                "tone": "positive"
              }
            ],
            "hand": null
          },
          {
            "id": "review",
            "label": "Review",
            "state": "hollow",
            "facts": [
              {
                "text": "approved ×1",
                "tone": "positive"
              }
            ],
            "hand": null
          },
          {
            "id": "rebase",
            "label": "Rebase",
            "state": "hollow",
            "facts": [
              {
                "text": "branch-3268 → main"
              }
            ],
            "hand": null
          },
          {
            "id": "land",
            "label": "Land",
            "state": "hollow",
            "facts": [
              {
                "text": "dropped from the queue · CLEAN",
                "tone": "error"
              }
            ],
            "hand": null
          }
        ],
        "sessionId": "lane-3268",
        "ctas": [
          {
            "kind": "stop-fixing",
            "label": "Stop fixing",
            "action": "stop-fixing",
            "input": {
              "pr": 3268
            }
          }
        ]
      }
    ],
    "yours": [
      {
        "stack": null,
        "region": "yours",
        "rowKind": "yours",
        "pr": 3119,
        "url": "https://github.com/example-org/monorepo/pull/3119",
        "title": "docs(arch): ADR-053 — notification system",
        "head": {
          "author": "brianjmeier",
          "initials": "BR",
          "waitingHours": 192
        },
        "glance": {
          "dot": "bad",
          "word": "✕ ADR Approval Gate · auto merge on",
          "verb": {
            "kind": "fix",
            "label": "Watch",
            "action": "watch",
            "input": {
              "pr": 3119
            }
          },
          "tone": "critical"
        },
        "steps": [
          {
            "id": "ci",
            "label": "CI",
            "state": "hollow",
            "facts": [
              {
                "text": "✕ ADR Approval Gate",
                "tone": "error"
              }
            ],
            "hand": null
          },
          {
            "id": "review",
            "label": "Review",
            "state": "hollow",
            "facts": [
              {
                "text": "approved ×1",
                "tone": "positive"
              }
            ],
            "hand": null
          },
          {
            "id": "rebase",
            "label": "Rebase",
            "state": "hollow",
            "facts": [
              {
                "text": "branch-3119 → main"
              }
            ],
            "hand": null
          },
          {
            "id": "land",
            "label": "Land",
            "state": "hollow",
            "facts": [
              {
                "text": "auto merge on",
                "tone": "positive"
              }
            ],
            "hand": null
          }
        ],
        "target": {
          "kind": "branch",
          "branch": "branch-3119"
        },
        "project": null,
        "waitingHours": 192,
        "ci": {
          "state": "failing",
          "failing": [
            "ADR Approval Gate"
          ]
        },
        "listed": false,
        "landing": {
          "kind": "armed"
        },
        "hand": null,
        "ctas": [
          {
            "kind": "disarm",
            "label": "Off",
            "action": "disarm",
            "input": {
              "pr": 3119
            }
          },
          {
            "kind": "fix",
            "label": "Watch",
            "action": "watch",
            "input": {
              "pr": 3119
            }
          }
        ]
      },
      {
        "stack": {
          "id": "pr-stack:3075",
          "rootPr": 3075,
          "parentPr": null,
          "index": 0,
          "level": 0,
          "size": 2,
          "prs": [
            3075,
            3131
          ]
        },
        "region": "yours",
        "rowKind": "yours",
        "pr": 3075,
        "url": "https://github.com/example-org/monorepo/pull/3075",
        "title": "feat(db): establish workspace document registry foundation",
        "head": {
          "author": "brianjmeier",
          "initials": "BR",
          "waitingHours": 28
        },
        "glance": {
          "dot": "bad",
          "word": "✕ ADR Approval Gate · changes requested · @alanpog · conflict",
          "verb": {
            "kind": "fix",
            "label": "Watch",
            "action": "watch",
            "input": {
              "pr": 3075
            }
          },
          "tone": "critical"
        },
        "steps": [
          {
            "id": "ci",
            "label": "CI",
            "state": "hollow",
            "facts": [
              {
                "text": "✕ ADR Approval Gate",
                "tone": "error"
              }
            ],
            "hand": null
          },
          {
            "id": "review",
            "label": "Review",
            "state": "hollow",
            "facts": [
              {
                "text": "changes requested · @alanpog",
                "tone": "error"
              }
            ],
            "hand": null
          },
          {
            "id": "rebase",
            "label": "Rebase",
            "state": "hollow",
            "facts": [
              {
                "text": "brian/the-4289-foundation-workspace-document-registry → main"
              },
              {
                "text": "conflict",
                "tone": "error"
              }
            ],
            "hand": null
          },
          {
            "id": "land",
            "label": "Land",
            "state": "hollow",
            "facts": [
              {
                "text": "auto merge off"
              }
            ],
            "hand": null
          }
        ],
        "target": {
          "kind": "branch",
          "branch": "brian/the-4289-foundation-workspace-document-registry"
        },
        "project": null,
        "waitingHours": 28,
        "ci": {
          "state": "failing",
          "failing": [
            "ADR Approval Gate"
          ]
        },
        "listed": false,
        "landing": {
          "kind": "plain"
        },
        "hand": null,
        "ctas": [
          {
            "kind": "fix",
            "label": "Watch",
            "action": "watch",
            "input": {
              "pr": 3075
            }
          }
        ]
      },
      {
        "stack": {
          "id": "pr-stack:3075",
          "rootPr": 3075,
          "parentPr": 3075,
          "index": 1,
          "level": 1,
          "size": 2,
          "prs": [
            3075,
            3131
          ]
        },
        "region": "yours",
        "rowKind": "yours",
        "pr": 3131,
        "url": "https://github.com/example-org/monorepo/pull/3131",
        "title": "feat(db): registry migrations + RLS on top of #3075",
        "head": {
          "author": "brianjmeier",
          "initials": "BR",
          "waitingHours": 26
        },
        "glance": {
          "dot": "live",
          "word": "✓ green · ready to merge",
          "verb": {
            "kind": "fix",
            "label": "Watch",
            "action": "watch",
            "input": {
              "pr": 3131
            }
          },
          "tone": null
        },
        "steps": [
          {
            "id": "ci",
            "label": "CI",
            "state": "hollow",
            "facts": [
              {
                "text": "✓ green at head",
                "tone": "positive"
              }
            ],
            "hand": null
          },
          {
            "id": "review",
            "label": "Review",
            "state": "hollow",
            "facts": [
              {
                "text": "approved ×1",
                "tone": "positive"
              }
            ],
            "hand": null
          },
          {
            "id": "rebase",
            "label": "Rebase",
            "state": "hollow",
            "facts": [
              {
                "text": "branch-3131 → brian/the-4289-foundation-workspace-document-registry"
              }
            ],
            "hand": null
          },
          {
            "id": "land",
            "label": "Land",
            "state": "hollow",
            "facts": [
              {
                "text": "ready to merge",
                "tone": "positive"
              },
              {
                "text": "auto merge off"
              }
            ],
            "hand": null
          }
        ],
        "target": {
          "kind": "branch",
          "branch": "branch-3131"
        },
        "project": null,
        "waitingHours": 26,
        "ci": {
          "state": "passing",
          "failing": []
        },
        "listed": false,
        "landing": {
          "kind": "ready"
        },
        "hand": null,
        "ctas": [
          {
            "kind": "merge",
            "label": "On",
            "action": "merge",
            "input": {
              "pr": 3131
            }
          },
          {
            "kind": "fix",
            "label": "Watch",
            "action": "watch",
            "input": {
              "pr": 3131
            }
          }
        ]
      },
      {
        "stack": null,
        "region": "yours",
        "rowKind": "yours",
        "pr": 3080,
        "url": "https://github.com/example-org/monorepo/pull/3080",
        "title": "ci: canary OpenCode on sandbox Vertex identity",
        "head": {
          "author": "brianjmeier",
          "initials": "BR",
          "waitingHours": 7
        },
        "glance": {
          "dot": "live",
          "word": "✓ green · ready to merge",
          "verb": {
            "kind": "fix",
            "label": "Watch",
            "action": "watch",
            "input": {
              "pr": 3080
            }
          },
          "tone": null
        },
        "steps": [
          {
            "id": "ci",
            "label": "CI",
            "state": "hollow",
            "facts": [
              {
                "text": "✓ green at head",
                "tone": "positive"
              }
            ],
            "hand": null
          },
          {
            "id": "review",
            "label": "Review",
            "state": "hollow",
            "facts": [
              {
                "text": "approved ×1",
                "tone": "positive"
              }
            ],
            "hand": null
          },
          {
            "id": "rebase",
            "label": "Rebase",
            "state": "hollow",
            "facts": [
              {
                "text": "branch-3080 → main"
              }
            ],
            "hand": null
          },
          {
            "id": "land",
            "label": "Land",
            "state": "hollow",
            "facts": [
              {
                "text": "ready to merge",
                "tone": "positive"
              },
              {
                "text": "auto merge off"
              }
            ],
            "hand": null
          }
        ],
        "target": {
          "kind": "branch",
          "branch": "branch-3080"
        },
        "project": null,
        "waitingHours": 7,
        "ci": {
          "state": "passing",
          "failing": []
        },
        "listed": false,
        "landing": {
          "kind": "ready"
        },
        "hand": null,
        "ctas": [
          {
            "kind": "merge",
            "label": "On",
            "action": "merge",
            "input": {
              "pr": 3080
            }
          },
          {
            "kind": "fix",
            "label": "Watch",
            "action": "watch",
            "input": {
              "pr": 3080
            }
          }
        ]
      },
      {
        "stack": null,
        "region": "yours",
        "rowKind": "yours",
        "pr": 3307,
        "url": "https://github.com/example-org/monorepo/pull/3307",
        "title": "fix(dashboard): harden mention composer selection",
        "head": {
          "author": "brianjmeier",
          "initials": "BR",
          "waitingHours": 6
        },
        "glance": {
          "dot": "live",
          "word": "✓ green · ready to merge",
          "verb": {
            "kind": "fix",
            "label": "Watch",
            "action": "watch",
            "input": {
              "pr": 3307
            }
          },
          "tone": null
        },
        "steps": [
          {
            "id": "ci",
            "label": "CI",
            "state": "hollow",
            "facts": [
              {
                "text": "✓ green at head",
                "tone": "positive"
              }
            ],
            "hand": null
          },
          {
            "id": "review",
            "label": "Review",
            "state": "hollow",
            "facts": [
              {
                "text": "approved ×1",
                "tone": "positive"
              }
            ],
            "hand": null
          },
          {
            "id": "rebase",
            "label": "Rebase",
            "state": "hollow",
            "facts": [
              {
                "text": "branch-3307 → main"
              }
            ],
            "hand": null
          },
          {
            "id": "land",
            "label": "Land",
            "state": "hollow",
            "facts": [
              {
                "text": "ready to merge",
                "tone": "positive"
              },
              {
                "text": "auto merge off"
              }
            ],
            "hand": null
          }
        ],
        "target": {
          "kind": "branch",
          "branch": "branch-3307"
        },
        "project": null,
        "waitingHours": 6,
        "ci": {
          "state": "passing",
          "failing": []
        },
        "listed": false,
        "landing": {
          "kind": "ready"
        },
        "hand": null,
        "ctas": [
          {
            "kind": "merge",
            "label": "On",
            "action": "merge",
            "input": {
              "pr": 3307
            }
          },
          {
            "kind": "fix",
            "label": "Watch",
            "action": "watch",
            "input": {
              "pr": 3307
            }
          }
        ]
      }
    ],
    "market": [
      {
        "stack": null,
        "region": "market",
        "rowKind": "market",
        "pr": 3220,
        "url": "https://github.com/example-org/monorepo/pull/3220",
        "title": "feat(auth): add reset-email deliverability diagnostics",
        "head": {
          "author": "alanpog",
          "initials": "AL",
          "waitingHours": 47
        },
        "glance": {
          "dot": null,
          "word": "CI + CodeRabbit at head",
          "verb": {
            "kind": "review",
            "label": "Review",
            "action": "review",
            "input": {
              "pr": 3220
            }
          },
          "tone": null
        },
        "steps": [
          {
            "id": "ci",
            "label": "CI",
            "state": "hollow",
            "facts": [],
            "hand": null
          },
          {
            "id": "review",
            "label": "Review",
            "state": "hollow",
            "facts": [],
            "hand": null
          },
          {
            "id": "rebase",
            "label": "Rebase",
            "state": "hollow",
            "facts": [],
            "hand": null
          },
          {
            "id": "land",
            "label": "Land",
            "state": "hollow",
            "facts": [],
            "hand": null
          }
        ],
        "target": {
          "kind": "sha",
          "sha": "aaaaaaa"
        },
        "project": null,
        "waitingHours": 47,
        "ci": null,
        "hand": null,
        "ctas": [
          {
            "kind": "review",
            "label": "Review",
            "action": "review",
            "input": {
              "pr": 3220
            }
          }
        ]
      },
      {
        "stack": null,
        "region": "market",
        "rowKind": "market",
        "pr": 3303,
        "url": "https://github.com/example-org/monorepo/pull/3303",
        "title": "feat(devservers): least-privilege sandbox-secret access",
        "head": {
          "author": "tiago",
          "initials": "TI",
          "waitingHours": 21
        },
        "glance": {
          "dot": null,
          "word": "needs volunteers · CI + CodeRabbit at head",
          "verb": {
            "kind": "review",
            "label": "Review",
            "action": "review",
            "input": {
              "pr": 3303
            }
          },
          "tone": null
        },
        "steps": [
          {
            "id": "ci",
            "label": "CI",
            "state": "hollow",
            "facts": [],
            "hand": null
          },
          {
            "id": "review",
            "label": "Review",
            "state": "hollow",
            "facts": [],
            "hand": null
          },
          {
            "id": "rebase",
            "label": "Rebase",
            "state": "hollow",
            "facts": [],
            "hand": null
          },
          {
            "id": "land",
            "label": "Land",
            "state": "hollow",
            "facts": [],
            "hand": null
          }
        ],
        "target": {
          "kind": "sha",
          "sha": "aaaaaaa"
        },
        "project": null,
        "waitingHours": 21,
        "ci": null,
        "hand": null,
        "ctas": [
          {
            "kind": "review",
            "label": "Review",
            "action": "review",
            "input": {
              "pr": 3303
            }
          }
        ]
      }
    ],
    "draftPrs": [
      {
        "stack": null,
        "region": "market",
        "rowKind": "market",
        "pr": 3312,
        "url": "https://github.com/example-org/monorepo/pull/3312",
        "title": "spike: live tiles",
        "head": {
          "author": "alanpog",
          "initials": "AL",
          "waitingHours": 30
        },
        "glance": {
          "dot": null,
          "word": "draft",
          "verb": null,
          "tone": null
        },
        "steps": [
          {
            "id": "ci",
            "label": "CI",
            "state": "hollow",
            "facts": [],
            "hand": null
          },
          {
            "id": "review",
            "label": "Review",
            "state": "hollow",
            "facts": [],
            "hand": null
          },
          {
            "id": "rebase",
            "label": "Rebase",
            "state": "hollow",
            "facts": [],
            "hand": null
          },
          {
            "id": "land",
            "label": "Land",
            "state": "hollow",
            "facts": [],
            "hand": null
          }
        ],
        "target": {
          "kind": "sha",
          "sha": "aaaaaaa"
        },
        "project": null,
        "waitingHours": 30,
        "ci": null,
        "hand": null,
        "ctas": []
      },
      {
        "stack": null,
        "region": "yours",
        "rowKind": "yours",
        "pr": 3311,
        "url": "https://github.com/example-org/monorepo/pull/3311",
        "title": "wip: phone drawer",
        "head": {
          "author": "brianjmeier",
          "initials": "BR",
          "waitingHours": 9
        },
        "glance": {
          "dot": null,
          "word": "",
          "verb": {
            "kind": "fix",
            "label": "Watch",
            "action": "watch",
            "input": {
              "pr": 3311
            }
          },
          "tone": null
        },
        "steps": [
          {
            "id": "ci",
            "label": "CI",
            "state": "hollow",
            "facts": [],
            "hand": null
          },
          {
            "id": "review",
            "label": "Review",
            "state": "hollow",
            "facts": [],
            "hand": null
          },
          {
            "id": "rebase",
            "label": "Rebase",
            "state": "hollow",
            "facts": [],
            "hand": null
          },
          {
            "id": "land",
            "label": "Land",
            "state": "hollow",
            "facts": [
              {
                "text": "auto merge off"
              }
            ],
            "hand": null
          }
        ],
        "target": {
          "kind": "branch",
          "branch": ""
        },
        "project": null,
        "waitingHours": 9,
        "ci": null,
        "listed": false,
        "landing": {
          "kind": "plain"
        },
        "hand": null,
        "ctas": [
          {
            "kind": "fix",
            "label": "Watch",
            "action": "watch",
            "input": {
              "pr": 3311
            }
          }
        ]
      },
      {
        "stack": null,
        "region": "yours",
        "rowKind": "yours",
        "pr": 3310,
        "url": "https://github.com/example-org/monorepo/pull/3310",
        "title": "wip: board links B",
        "head": {
          "author": "brianjmeier",
          "initials": "BR",
          "waitingHours": 3
        },
        "glance": {
          "dot": null,
          "word": "",
          "verb": {
            "kind": "fix",
            "label": "Watch",
            "action": "watch",
            "input": {
              "pr": 3310
            }
          },
          "tone": null
        },
        "steps": [
          {
            "id": "ci",
            "label": "CI",
            "state": "hollow",
            "facts": [],
            "hand": null
          },
          {
            "id": "review",
            "label": "Review",
            "state": "hollow",
            "facts": [],
            "hand": null
          },
          {
            "id": "rebase",
            "label": "Rebase",
            "state": "hollow",
            "facts": [],
            "hand": null
          },
          {
            "id": "land",
            "label": "Land",
            "state": "hollow",
            "facts": [
              {
                "text": "auto merge off"
              }
            ],
            "hand": null
          }
        ],
        "target": {
          "kind": "branch",
          "branch": ""
        },
        "project": null,
        "waitingHours": 3,
        "ci": null,
        "listed": false,
        "landing": {
          "kind": "plain"
        },
        "hand": null,
        "ctas": [
          {
            "kind": "fix",
            "label": "Watch",
            "action": "watch",
            "input": {
              "pr": 3310
            }
          }
        ]
      }
    ],
    "status": [
      "PR data updated 2m ago"
    ],
    "switches": {
      "reviewing": false,
      "fixing": true
    },
    "reviewPublication": "agent-choice",
    "repository": "example-org/monorepo"
  }
} as const
