import { Children, Fragment } from "react";
import {
  Pressable,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";

import { AppText } from "./AppText";
import { ChevronRightIcon } from "./icons";
import { useTheme } from "@/theme/useTheme";

type GroupProps = {
  children: React.ReactNode;
  /** Small caps heading above the group. */
  title?: string;
  style?: StyleProp<ViewStyle>;
};

/** Rounded container that hairline-separates its rows. */
export function SettingsGroup({ children, title, style }: GroupProps) {
  const theme = useTheme();
  const rows = Children.toArray(children);

  return (
    <View style={[styles.groupWrap, style]}>
      {title ? (
        <AppText variant="label" color="secondary" style={styles.groupTitle}>
          {title.toUpperCase()}
        </AppText>
      ) : null}
      <View
        style={[
          styles.group,
          {
            backgroundColor: theme.colors.surface.card,
            borderColor: theme.colors.border.subtle,
          },
        ]}
      >
        {rows.map((row, i) => (
          <Fragment key={i}>
            {i > 0 ? (
              <View
                style={[
                  styles.divider,
                  { backgroundColor: theme.colors.border.subtle },
                ]}
              />
            ) : null}
            {row}
          </Fragment>
        ))}
      </View>
    </View>
  );
}

type RowProps = {
  label: string;
  sublabel?: string;
  /** Right-aligned static text, e.g. a version number. */
  value?: string;
  onPress?: () => void;
  /** Tint the label to mark an irreversible action. */
  destructive?: boolean;
};

export function SettingsRow({
  label,
  sublabel,
  value,
  onPress,
  destructive = false,
}: RowProps) {
  const theme = useTheme();

  const content = (
    <View style={styles.row}>
      <View style={styles.rowText}>
        <AppText
          variant="bodySemibold"
          style={destructive ? { color: theme.colors.accent.primary } : undefined}
        >
          {label}
        </AppText>
        {sublabel ? (
          <AppText variant="caption" color="muted" style={styles.sublabel}>
            {sublabel}
          </AppText>
        ) : null}
      </View>
      {value ? (
        <AppText variant="body" color="muted">
          {value}
        </AppText>
      ) : onPress ? (
        <ChevronRightIcon size={20} color={theme.colors.text.muted} />
      ) : null}
    </View>
  );

  if (!onPress) return content;

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => (pressed ? styles.pressed : undefined)}
    >
      {content}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  groupWrap: { marginBottom: 16 },
  groupTitle: { marginBottom: 8, marginLeft: 4 },
  group: {
    borderRadius: 16,
    borderWidth: 1,
    overflow: "hidden",
  },
  divider: { height: StyleSheet.hairlineWidth },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  rowText: { flex: 1 },
  sublabel: { marginTop: 3, letterSpacing: 0 },
  pressed: { opacity: 0.6 },
});
