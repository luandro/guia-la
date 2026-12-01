import type { Meta, StoryObj } from "@storybook/react";
import { View } from "react-native";

import { Button } from "./Button";
import { StoryCanvas } from "./story-frame";
import { Text } from "./Text";
import { TextInput } from "./TextInput";

/**
 * Focus-order stories (phase 03, task 8). The phase's QA journey 3:
 * keyboard-navigate the Button and TextInput stories — visible focus,
 * logical order, Enter/Space activation. On web (react-native-web) these
 * render real focusable DOM, so the tab order here is what a keyboard user
 * gets. Reviewers can check that the order matches visual reading order.
 * TextInput changes its border to the focus token. Button has no custom
 * focus styling; assess the browser's default indicator separately.
 * Button focus styling needs a design decision and is deferred.
 *
 * The English strings below are story-only copy, not shipped UI (D-14).
 */

function FocusForm() {
  return (
    <View style={{ gap: 16, maxWidth: 360 }}>
      <Text variant="heading">Keyboard order</Text>
      <Text variant="bodySmall">
        Press Tab to move through the fields and the button. Text inputs change
        border on focus; Enter/Space activates the button.
      </Text>
      <TextInput label="Name" hint="First field in the order" />
      <TextInput label="Email" hint="Second field" />
      <TextInput label="Notes" placeholder="Third field" />
      <View style={{ flexDirection: "row", gap: 12 }}>
        <Button label="Save" onPress={() => {}} />
        <Button label="Cancel" variant="secondary" onPress={() => {}} />
      </View>
    </View>
  );
}

const meta: Meta = {
  title: "Patterns/Focus order",
  component: View,
};

export default meta;

type Story = StoryObj<typeof meta>;

/** The full form: three text inputs then two buttons, in reading order. */
export const FormTabOrder: Story = {
  render: () => (
    <StoryCanvas>
      <FocusForm />
    </StoryCanvas>
  ),
};

/** Buttons alone: each is a 44pt target reachable by Tab, Enter/Space. */
export const ButtonTabStops: Story = {
  render: () => (
    <StoryCanvas>
      <View style={{ gap: 12, maxWidth: 360 }}>
        <Button label="Primary" onPress={() => {}} />
        <Button label="Secondary" variant="secondary" onPress={() => {}} />
        <Button label="Ghost" variant="ghost" onPress={() => {}} />
        <Button label="Disabled" disabled />
      </View>
    </StoryCanvas>
  ),
};

/** Inputs alone: focus moves label-to-error in DOM order, error included. */
export const TextInputTabStops: Story = {
  render: () => (
    <StoryCanvas>
      <View style={{ gap: 16, maxWidth: 360 }}>
        <TextInput label="Search" hint="Idle" />
        <TextInput label="Email" error="Missing an @ sign" defaultValue="x" />
        <TextInput
          label="Village"
          hint="Read-only"
          editable={false}
          value="Vila"
        />
      </View>
    </StoryCanvas>
  ),
};
