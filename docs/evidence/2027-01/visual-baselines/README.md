# New visual baselines: old and new side by side

One sheet per group of stories, and one for the three app pages. In each pair
the old picture (`main` at `2e1a9356`) is on the left and the new one on the
right. 120 pictures changed and 6 are new: the five tabs stories and the tides
table.

- [pages](pages.png)
- [patterns-focus-order](patterns-focus-order.png)
- [patterns-state-matrix](patterns-state-matrix.png)
- [primitives-button](primitives-button.png)
- [primitives-card](primitives-card.png)
- [primitives-chip](primitives-chip.png)
- [primitives-emptystate](primitives-emptystate.png)
- [primitives-errorstate](primitives-errorstate.png)
- [primitives-heading](primitives-heading.png)
- [primitives-listrow](primitives-listrow.png)
- [primitives-mapplaceholder](primitives-mapplaceholder.png)
- [primitives-offlinebanner](primitives-offlinebanner.png)
- [primitives-skeleton](primitives-skeleton.png)
- [primitives-tabs](primitives-tabs.png)
- [primitives-textinput](primitives-textinput.png)
- [primitives-text](primitives-text.png)
- [tokens-token-sheet](tokens-token-sheet.png)
- [widgets-guides](widgets-guides.png)
- [widgets-local-services](widgets-local-services.png)
- [widgets-places](widgets-places.png)
- [widgets-tides](widgets-tides.png)
- [widgets-trails](widgets-trails.png)
- [widgets-transport-next-departure](widgets-transport-next-departure.png)
- [widgets-transport](widgets-transport.png)
- [widgets-transport-timetables](widgets-transport-timetables.png)

Made on 2027-01-02 from the pictures that `scripts/visual.sh --update` wrote
in the pinned image, on the code of `5c6f7f04`. The sheets have fewer colors than the
pictures themselves, which are in `tools/visual-check/__screenshots__/`.

Runs (the last line of each log):

- `scripts/visual.sh --update`: "133 passed (2.2m)"
- `scripts/visual.sh`, first comparison: "133 passed (1.8m)"
- `scripts/visual.sh`, second comparison: "133 passed (2.0m)"

Two pictures became much shorter, because the redesign draws less there:

- `widgets-transport-timetables--list` shows only the picker of the route.
- `widgets-transport-timetables--route` opens on today, with the week in a tab.
