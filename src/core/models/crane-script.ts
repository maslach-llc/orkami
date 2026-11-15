// The crane's script (D23), the same data as `models/crane.orkami.json` at the package root: the
// core cannot import a JSON file from outside `src/` (doc 12), so the script is kept here as well
// and `test/crane.test.ts` proves the two equal, key for key. Edit the JSON, then copy it here.
import type { Script } from '../script/schema.ts'

export const craneScript: Script = {
  "orkami": 1,
  "name": "crane",
  "title": "The traditional crane",
  "source": "Traditional (orizuru), folded from a square in the order of docs/study/04-models-in-steps.md, section 6, in our own words and our own geometry.",
  "paper": {
    "shape": "square",
    "front": "colour",
    "back": "white"
  },
  "steps": [
    {
      "id": "square",
      "rotate": 135,
      "marks": {
        "neckSpine": {
          "mid": [
            "corner.tr",
            "center"
          ]
        },
        "tailSpine": {
          "mid": [
            "corner.bl",
            "center"
          ]
        },
        "headSpine": {
          "along": [
            "corner.tr",
            "center",
            0.1
          ]
        }
      },
      "hold": 300,
      "caption": "Lay the square coloured side up and turn it so a corner points up."
    },
    {
      "id": "preliminaryBase",
      "collapse": "preliminary",
      "hold": 300,
      "caption": "Collapse the square into a preliminary base: the middle lines fold one way, a diagonal the other, and the four corners meet at the open end at the bottom."
    },
    {
      "id": "kiteFrontLeft",
      "fold": "valley",
      "line": {
        "edgeTo": [
          [
            "corner.tr",
            "mid.right"
          ],
          [
            "center",
            "corner.br"
          ]
        ]
      },
      "marks": {
        "pFront": {
          "meet": [
            [
              "corner.tr",
              {
                "mid": [
                  "mid.top",
                  "mid.right"
                ]
              }
            ],
            [
              "center",
              "mid.top"
            ]
          ]
        }
      },
      "hold": 300,
      "caption": "Fold the lower left edge of the front flap in to lie along the centre line."
    },
    {
      "id": "kiteFrontRight",
      "fold": "valley",
      "line": {
        "edgeTo": [
          [
            "corner.br",
            "mid.bottom"
          ],
          [
            "center",
            "corner.br"
          ]
        ]
      },
      "marks": {
        "qFront": {
          "meet": [
            [
              "corner.br",
              {
                "mid": [
                  "mid.left",
                  "mid.bottom"
                ]
              }
            ],
            [
              "center",
              "mid.left"
            ]
          ]
        }
      },
      "hold": 300,
      "caption": "Fold the lower right edge in to the centre line the same way: a kite."
    },
    {
      "id": "unfoldKiteFrontRight",
      "unfold": "kiteFrontRight",
      "hold": 300,
      "caption": "Unfold the right kite fold; its crease stays in the paper."
    },
    {
      "id": "unfoldKiteFrontLeft",
      "unfold": "kiteFrontLeft",
      "hold": 300,
      "caption": "Unfold the left one too."
    },
    {
      "id": "petalFront",
      "petal": "corner.br",
      "hold": 300,
      "caption": "Petal fold: lift the bottom point of the front layer up on the line joining the tops of the kite creases, and let its sides fold in along them."
    },
    {
      "id": "turnOverBack",
      "turnOver": true,
      "hold": 300,
      "caption": "Turn the model over."
    },
    {
      "id": "kiteBackLeft",
      "fold": "valley",
      "line": {
        "edgeTo": [
          [
            "corner.tl",
            "mid.top"
          ],
          [
            "center",
            "corner.tl"
          ]
        ]
      },
      "hold": 300,
      "caption": "Fold the lower left edge of this side's flap in to the centre line."
    },
    {
      "id": "kiteBackRight",
      "fold": "valley",
      "line": {
        "edgeTo": [
          [
            "corner.tl",
            "mid.left"
          ],
          [
            "center",
            "corner.tl"
          ]
        ]
      },
      "hold": 300,
      "caption": "And the lower right edge."
    },
    {
      "id": "unfoldKiteBackRight",
      "unfold": "kiteBackRight",
      "hold": 300,
      "caption": "Unfold the right kite fold."
    },
    {
      "id": "unfoldKiteBackLeft",
      "unfold": "kiteBackLeft",
      "hold": 300,
      "caption": "Unfold the left one."
    },
    {
      "id": "petalBack",
      "petal": "corner.tl",
      "hold": 300,
      "caption": "Petal fold this side the same way. This is the bird base: two long points up, two legs down."
    },
    {
      "id": "narrowBackLeft",
      "fold": "valley",
      "line": {
        "edgeTo": [
          [
            "corner.tr",
            "pFront"
          ],
          [
            "corner.tr",
            "center"
          ]
        ]
      },
      "hold": 300,
      "caption": "Narrow the legs: fold the lower left edge of the top layer in to the centre line."
    },
    {
      "id": "narrowBackRight",
      "fold": "valley",
      "line": {
        "edgeTo": [
          [
            "corner.tr",
            "qFront"
          ],
          [
            "corner.tr",
            "center"
          ]
        ]
      },
      "hold": 300,
      "caption": "And the lower right edge."
    },
    {
      "id": "turnOverFront",
      "turnOver": true,
      "hold": 300,
      "caption": "Turn the model over again."
    },
    {
      "id": "narrowFrontLeft",
      "fold": "valley",
      "line": {
        "edgeTo": [
          [
            "corner.tr",
            "pFront"
          ],
          [
            "corner.tr",
            "center"
          ]
        ]
      },
      "hold": 300,
      "caption": "Narrow this side's legs the same way: the lower left edge in to the centre line."
    },
    {
      "id": "narrowFrontRight",
      "fold": "valley",
      "line": {
        "edgeTo": [
          [
            "corner.tr",
            "qFront"
          ],
          [
            "corner.tr",
            "center"
          ]
        ]
      },
      "hold": 300,
      "caption": "And the lower right edge."
    },
    {
      "id": "neck",
      "reverse": "inside",
      "flap": "neckSpine",
      "line": {
        "through": {
          "along": [
            "mid.top",
            "corner.tr",
            0.1
          ]
        },
        "angle": 105,
        "from": [
          "corner.tr",
          "center"
        ]
      },
      "hold": 300,
      "caption": "Inside reverse fold the left leg up between the layers of the body: the neck."
    },
    {
      "id": "tail",
      "reverse": "inside",
      "flap": "tailSpine",
      "line": {
        "through": {
          "along": [
            "mid.top",
            "corner.bl",
            0.1
          ]
        },
        "angle": -105,
        "from": [
          "corner.bl",
          "center"
        ]
      },
      "hold": 300,
      "caption": "Inside reverse fold the right leg up the same way: the tail."
    },
    {
      "id": "head",
      "reverse": "inside",
      "flap": "headSpine",
      "line": {
        "through": {
          "along": [
            "corner.tr",
            "neckSpine",
            0.3
          ]
        },
        "angle": 45,
        "from": [
          "neckSpine",
          "corner.tr"
        ]
      },
      "hold": 300,
      "caption": "Inside reverse fold the tip of the neck down: the head."
    },
    {
      "id": "wingFront",
      "fold": "valley",
      "line": {
        "through": {
          "along": [
            "mid.top",
            "center",
            0.5
          ]
        },
        "perpendicular": [
          "mid.top",
          "center"
        ]
      },
      "moving": "corner.br",
      "hold": 300,
      "caption": "Fold the front wing down across the body."
    },
    {
      "id": "turnOverWing",
      "turnOver": true,
      "hold": 300,
      "caption": "Turn the model over."
    },
    {
      "id": "wingBack",
      "fold": "valley",
      "line": {
        "through": {
          "along": [
            "mid.top",
            "center",
            0.5
          ]
        },
        "perpendicular": [
          "mid.top",
          "center"
        ]
      },
      "moving": "corner.tl",
      "hold": 300,
      "caption": "Fold the other wing down the same way."
    },
    {
      "id": "crane",
      "turnOver": true,
      "hold": 300,
      "caption": "Turn it back: the crane."
    }
  ]
}
