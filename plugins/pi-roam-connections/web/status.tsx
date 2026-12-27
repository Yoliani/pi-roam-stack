import { Text } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { messages } from "../messages.ts";

export function ConnectionsStatus() {
	const { t } = useMessages(messages);
	return <Text>{t("about")}</Text>;
}
