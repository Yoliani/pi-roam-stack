import { allow, constant, defineFacet, deny } from "@earendil-works/pi-roam/v1";
import { Phone, ProjectLooks } from "./contract.ts";

export default defineFacet((host) => {
	host.serve(
		Phone,
		// `self.get` holds as this object's principal, the person who asks.
		(_params, _principal, _admitted, self) => ({ looks: self.get(ProjectLooks, {}).looks }),
		{
			admit: (_params, principal) =>
				constant(principal.kind === "person" ? allow({ person: principal.person }) : deny("only a person")),
		},
	);
});
