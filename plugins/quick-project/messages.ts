// Texts people read in the Quick new project command and its command menu page.

import { quickProjectPlugin } from "./plugin.ts";

const en = {
	quickNewProject: "Quick new project…",
	folderOnMachine: (machine: string) => `Project folder on ${machine}`,
	machineHeading: "Machine",
	otherMachines: "Other machines",
	machineOffline: "Offline",
	noMachine: "No machine is online right now.",
	createProject: (name: string) => `Create project “${name}”`,
	createFolderProject: (name: string) => `Create folder & project “${name}”`,
	projectNamed: (name: string) => `Project “${name}”`,
	newFolders: (path: string, count: number) => `${path} · ${count} new folders`,
	home: "Home",
	browse: "Browse folders…",
	connecting: "Connecting…",
	fallbackProjectName: "Project",
};

export const messages = quickProjectPlugin.messages({
	en,
	de: {
		...en,
		quickNewProject: "Schnelles neues Projekt…",
		folderOnMachine: (machine: string) => `Projektordner auf ${machine}`,
		machineHeading: "Rechner",
		otherMachines: "Andere Rechner",
		machineOffline: "Offline",
		noMachine: "Derzeit ist kein Rechner online.",
		createProject: (name: string) => `Projekt „${name}“ erstellen`,
		createFolderProject: (name: string) => `Ordner & Projekt „${name}“ erstellen`,
		projectNamed: (name: string) => `Projekt „${name}“`,
		newFolders: (path: string, count: number) => `${path} · ${count} neue Ordner`,
		home: "Startordner",
		browse: "Ordner durchsuchen…",
		connecting: "Verbindet…",
		fallbackProjectName: "Projekt",
	},
});
