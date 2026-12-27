// Another plugin that puts its own model picker and model commands in the place of Pi's, for the page tests.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { Components, componentOf } from "@earendil-works/pi-roam/v1/web";
import {
	ModelCommands,
	type ModelCommandsProps,
	ModelPicker,
	type ModelPickerProps,
} from "@earendil-works/pi-roam/v1/web/providers";

const SAYS = "Their picker";
const names = (rows: ModelPickerProps["models"]) =>
	(rows ?? []).flatMap((row) => row.models.map(({ name }) => name)).join(", ");

function Picker({ models }: ModelPickerProps) {
	return <span data-their-picker={names(models)}>{SAYS}</span>;
}

function Commands({ models }: ModelCommandsProps) {
	return <span data-their-commands={names(models)} hidden />;
}

export default defineFacet((_host, self) => {
	self.contribute(Components, [
		componentOf(ModelPicker, Picker, { replaces: true }),
		componentOf(ModelCommands, Commands, { replaces: true }),
	]);
});
