import { useEffect } from "react";
import { router } from "expo-router";
import { View, ActivityIndicator, StyleSheet } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Colors } from "@/constants/colors";

export default function EntryScreen() {
  useEffect(() => {
    const check = async () => {
      const seen = await AsyncStorage.getItem("giftbite_onboarded");
      const token = await AsyncStorage.getItem("giftbite_token");
      
      if (!seen) {
        router.replace("/onboarding");
      } else if (!token) {
        router.replace("/(auth)/login");
      } else {
        router.replace("/(tabs)");
      }
    };
    check();
  }, []);

  return (
    <View style={styles.container}>
      <ActivityIndicator size="large" color={Colors.primary} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.light.background,
    alignItems: "center",
    justifyContent: "center",
  },
});
