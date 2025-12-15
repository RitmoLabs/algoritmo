import NetInfo from "@react-native-community/netinfo";

export const hasInternet = async () => {
  let networkState = false;
  await NetInfo.fetch().then((state) => {
    networkState = state.isConnected;
  });
  return networkState;
};