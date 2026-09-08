import { Pressable, StyleSheet } from "react-native";

import { BellIcon, BellOffIcon } from "@/components/ui/icons";
import { useGameNotificationPref } from "@/games/useGameNotificationPref";
import { hapticLight } from "@/utils/haptics";
import { useTheme } from "@/theme/useTheme";

type Props = { gameType: string };

/** Header bell that mutes or unmutes "your turn" pushes for one game. */
export function TurnAlertsToggle({ gameType }: Props) {
  const theme = useTheme();
  const { enabled, toggle } = useGameNotificationPref(gameType);
  const Icon = enabled ? BellIcon : BellOffIcon;

  return (
    <Pressable
      onPress={() => {
        void hapticLight();
        toggle();
      }}
      hitSlop={12}
      style={styles.button}
      accessibilityRole="switch"
      accessibilityState={{ checked: enabled }}
      accessibilityLabel={
        enabled ? "Turn alerts on, tap to mute" : "Turn alerts muted, tap to enable"
      }
    >
      <Icon
        size={24}
        color={enabled ? theme.colors.accent.primary : theme.colors.text.muted}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { alignItems: "flex-end" },
});
