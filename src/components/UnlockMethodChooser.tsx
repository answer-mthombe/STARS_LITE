import { Pressable, StyleSheet, View } from "react-native";

import { AppText } from "@/components/ui";
import { colors } from "@/theme";
import type { UnlockMethod } from "@/unlock/chosenMethod";

const OPTIONS: { value: UnlockMethod; title: string; hint: string }[] = [
  { value: "fingerprint", title: "Fingerprint", hint: "Use your phone's fingerprint sensor." },
  { value: "device_lock", title: "PIN", hint: "Use your phone's screen-lock PIN." },
];

type Props = {
  value: UnlockMethod | null;
  onChange: (method: UnlockMethod) => void;
  disabled?: boolean;
};

/** Two big choices: fingerprint or PIN. */
export function UnlockMethodChooser({ value, onChange, disabled }: Props) {
  return (
    <View style={styles.row}>
      {OPTIONS.map((o) => {
        const selected = value === o.value;
        return (
          <Pressable
            key={o.value}
            disabled={disabled}
            onPress={() => onChange(o.value)}
            accessibilityRole="radio"
            accessibilityState={{ selected, disabled: !!disabled }}
            style={[styles.card, selected && styles.cardSelected, disabled && { opacity: 0.6 }]}
          >
            <AppText variant="body" style={[styles.title, selected && { color: colors.ink.inverse }]}>
              {o.title}
            </AppText>
            <AppText variant="body" style={[styles.hint, selected && { color: colors.ink.inverse }]}>
              {o.hint}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: 10 },
  card: {
    flex: 1,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.palette.accent,
    backgroundColor: "transparent",
  },
  cardSelected: { backgroundColor: colors.palette.accent },
  title: { fontWeight: "900", color: colors.palette.accent },
  hint: { marginTop: 4, fontSize: 12, color: colors.ink.muted },
});