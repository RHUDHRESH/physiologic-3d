"""Human-readable restatements of the four generated questions and their choices."""

QUESTIONS = {
    1: (
        "From orange to teal, which direction has the largest component in the wrist camera plane?",
        "In the right panel’s coordinate system, how would you predominantly move from the first colored block to the second, taking orange as the origin and teal as the destination?",
        "Classify the principal axis and sign of the orange-to-teal separation in wrist-local image axes.",
        "Treat the teal center as a displacement from the orange center. Which signed wrist-camera direction dominates?",
        "An operator is steering by the close-up view. Choose the principal direction from the warm-colored block to the teal one using that wrist image.",
        "Ignore the magnitude along the optical axis. What is the strongest planar bearing of teal relative to orange in the right view?",
        "Report the leading wrist-plane direction when the origin is the orange cube and the endpoint is the teal cube.",
        "Project the center displacement from orange to teal onto the two wrist-view axes. Which of the four directions corresponds to its larger absolute component?",
    ),
    2: (
        "How far at most does the center of the orange beam travel in the first second after pulling the yellow prop without an impulse?",
        "Choose the interval for the beam’s peak center displacement over the next second if the yellow support alone disappears and the initial state is unchanged.",
        "In an intervention limited to removing the yellow prop, what is the largest departure from the orange beam’s initial center during one second?",
        "Predict the maximum shift of the orange slab center after deleting the yellow prop, leaving all other starting poses undisturbed. Use a one-second horizon.",
        "What interval describes the top displacement of the orange beam’s centroid within one second of removing the yellow brace? Assume no push during removal.",
        "Imagine withdrawing the yellow strut without knocking the beam. To what distance category does the orange center’s largest one-second excursion belong?",
        "Which magnitude band covers the farthest the orange beam’s center reaches from its origin in the second after an impulse-free removal of the yellow support?",
        "Remove only the yellow prop and leave the remaining scene as shown. Bin the maximum distance from the starting center of the orange beam over the following second.",
        "With no shove imparted to the stack, lift away its yellow auxiliary leg. During a one-second watch, which interval captures the largest change in orange-centroid position?",
        "The yellow brace is the intervention target. Estimate the orange load-bearing member’s peak excursion within one second of its removal with no applied impulse.",
        "Suppose the lower yellow piece vanishes at time zero. The remaining bodies begin as pictured. Give the distance bucket for the farthest position of the beam center through time one second.",
        "What maximum centroid shift should an observer record for the orange span during one second of free motion after loss of the yellow prop? Ignore forces from the removal action itself.",
        "Consider the blue base the support that stays in place and the yellow support the one lifted away without a push. Select the greatest orange midpoint movement observed in the ensuing second.",
        "For the yellow-support-ablation trial, report the peak one-second departure of the orange member’s center from its starting point. The trial applies no bump to the stack.",
        "In a support-failure test, the gold-colored leg disappears while every other part starts from its current pose. What is the movement bracket for the orange beam center farthest from home in the first second?",
        "A motion recorder follows the middle of the orange beam. Categorize its highest displacement in the first second after a clean removal of the yellow support, before any other intervention.",
        "Imagine releasing the yellow support contact without pulling adjoining parts. During one second of resulting motion, which answer brackets the greatest distance traveled away from the starting orange-beam center?",
        "Inspect the loaded shelf-like beam on the colored supports. If the yellow support contributes no contact from now on and removal adds no impulse, pick the interval for worst orange-center translation from its initial pose in one second.",
        "Predict the upper envelope of orange-center motion over one second with the yellow prop absent and no added push. Return the bracket containing that envelope.",
        "Start from the pictured balance. Let the yellow strut drop out of the contact configuration without moving the neighboring blocks, and classify the orange beam-center displacement at its worst point within one second.",
    ),
    3: (
        "How many of four straight, table-axis paths let the white jaws reach and fit around the turquoise target without collisions?",
        "Count feasible in-plane approaches aligned with the table axes. Test the central teal block with the pictured parallel jaw spacing and require an unobstructed path.",
        "Choose the number of collision-free axial accesses for the white gripper; an access also requires sufficient room between the jaws to straddle the teal center block.",
        "Treat each table-axis direction as a separate straight-in trial. How many permit the parallel jaws to fit around the teal target without striking an object?",
        "Classify the number of allowed linear entries into the middle cyan block’s grasp pose. Use the four table directions, the white jaws’ opening, and nearby obstacles.",
        "The target is teal and the jaws are white. Of the four candidate directions along the table axes, count those compatible with both obstacle avoidance and a wide enough opening.",
        "Find the tally of axial paths on which the displayed gripper can approach the central block without interference, rejecting openings that cannot span the block.",
        "Consider a gripper that can translate straight inward along either sign of either tabletop axis. With the illustrated opening, how many collision-free ways can it reach around the central teal object?",
    ),
    4: (
        "Where in the four-frame setup-to-close sequence does the first error occur, and what kind of error is it?",
        "Diagnose the earliest fault in the paired recording of setup, pickup, insertion and drawer closure. Give its time step and class.",
        "Select the chronology and diagnosis compatible with the first deviation from nominal behavior in this four-stage episode.",
        "Track the loading episode from approach to final drawer movement. Which alternative names the earliest failure event and the frame when it begins?",
        "Classify the first failed action across the ordered setup, lift, place and shut stages, identifying the frame as well as the failure mode.",
        "Compare the four snapshots in sequence. When does the earliest problem appear, and what went wrong at that point?",
        "A diagnostic log needs the first failure on the timeline, labeled by both event type and keyframe. Which log entry fits the displayed rollout?",
        "Localize the first non-nominal condition in the four pictured operation phases, and choose its paired time and fault category.",
        "Mark the earliest interruption on the setup–pickup–insert–close timeline. Report both which snapshot contains it and how the motion fails.",
        "As the pictured sequence runs, which listed incident should be recorded first in a troubleshooting report? Preserve its indicated index and diagnosis.",
        "A technician reviews the keyframes in succession. Select the first frame whose geometry is inconsistent with the intended manipulation and identify the observed problem.",
        "Which incident description matches the first deviation during the four-step handling cycle? Use the step number provided with each description.",
        "Find the failure onset in the image strip of the sorting motion. Which of the listed frame-and-mode pairs records it correctly?",
        "Identify the earliest point at which the robot's operation is no longer nominal. Match the image number with the physical error in the option list.",
    ),
}

CHOICE_ALIASES = {
    "Wrist-image right": ("Rightward", "Toward the right edge", "Positive horizontal direction in the wrist view", "Screen-right"),
    "Wrist-image left": ("Leftward", "Toward the left edge", "Negative horizontal direction in the wrist view", "Screen-left"),
    "Wrist-image up": ("Upward", "Toward the top edge", "Positive vertical direction in the wrist view", "Screen-up"),
    "Wrist-image down": ("Downward", "Toward the bottom edge", "Negative vertical direction in the wrist view", "Screen-down"),
    "No more than 20 mm": ("20 mm or below", "At most two centimeters", "Up to and including 20 mm", "[0, 20] mm"),
    "Over 20 mm and at most 75 mm": ("Above 20 mm, through 75 mm", "More than 2 and at most 7.5 centimeters", "Greater than 20 mm but no greater than 75 mm", "(20, 75] mm"),
    "Over 75 mm and at most 115 mm": ("Above 75 mm, through 115 mm", "More than 7.5 and at most 11.5 centimeters", "Greater than 75 mm but no greater than 115 mm", "(75, 115] mm"),
    "Over 115 mm": ("Beyond 115 mm", "More than 11.5 centimeters", "Strictly greater than 115 mm", "(115, infinity) mm"),
    "Zero approaches": ("None", "No valid entry", "All four fail", "0"),
    "One approach": ("Exactly one", "A single valid entry", "Three of the four fail", "1"),
    "Two approaches": ("Exactly two", "Two valid entries", "Half of the four pass", "2"),
    "Three or more approaches": ("At least three", "Three or four valid entries", "A strict majority pass", "3–4"),
    "Frame 2: payload slips at pickup": ("Pickup slip, second frame", "At the lift, the load slides out of alignment (2)", "2, pickup with payload slippage", "Slip when the grasp lifts the load, frame two"),
    "Frame 3: insertion stops above tray": ("Insertion hangs above the tray, third frame", "The load stays too high at placement (3)", "3, tray hover", "Residual vertical gap during insertion, frame three"),
    "Frame 3: gripper or load grazes tray obstacle": ("Obstacle contact on insertion, third frame", "The manipulator or payload hits the tray-side barrier at placement (3)", "3, edge graze", "Contact with the obstacle during insertion, frame three"),
    "Frame 4: drawer stays partly open": ("Incomplete drawer closure, fourth frame", "The drawer leaves a gap at the end of closing (4)", "4, drawer ajar", "Remaining drawer opening after the close phase, frame four"),
}


def restate(question, choices, pillar, variant):
    if any(choice not in CHOICE_ALIASES for choice in choices):
        return question, choices
    templates = QUESTIONS[pillar]
    phrasing = templates[variant % len(templates)]
    alias_index = (variant // len(templates)) % 4
    aliases = [CHOICE_ALIASES[choice][alias_index] for choice in choices]
    return phrasing, aliases
