import assert from "node:assert/strict";
import test from "node:test";
import { NAME_MAX } from "@earendil-works/pi-roam/v1";
import { continuedQuery, pathAsk, projectNameFromPath, spokenFolder } from "../path-query.ts";

test("pathAsk classifies empty, search words, and home/absolute/relative paths", () => {
	const home = "/home/pasky";
	assert.deepEqual(pathAsk("   ", home), { kind: "empty" });
	assert.deepEqual(pathAsk("roam", home), { kind: "search", words: "roam" });
	assert.deepEqual(pathAsk("~", home), { kind: "path", folder: home, prefix: "", path: home });
	assert.deepEqual(pathAsk("~/projects/pi", home), {
		kind: "path",
		folder: "/home/pasky/projects",
		prefix: "pi",
		path: "/home/pasky/projects/pi",
	});
	assert.deepEqual(pathAsk("~/projects/pi/", home), {
		kind: "path",
		folder: "/home/pasky/projects/pi",
		prefix: "",
		path: "/home/pasky/projects/pi",
	});
	assert.deepEqual(pathAsk("/opt/code/app", home), {
		kind: "path",
		folder: "/opt/code",
		prefix: "app",
		path: "/opt/code/app",
	});
	assert.deepEqual(pathAsk("projects/foo", home), {
		kind: "path",
		folder: "/home/pasky/projects",
		prefix: "foo",
		path: "/home/pasky/projects/foo",
	});
	assert.deepEqual(pathAsk("~/projects", undefined), { kind: "waiting" });
	assert.deepEqual(pathAsk("/opt/code", undefined), {
		kind: "path",
		folder: "/opt",
		prefix: "code",
		path: "/opt/code",
	});
});

test("projectNameFromPath derives basename and handles roots and NAME_MAX", () => {
	assert.equal(projectNameFromPath("/home/pasky/projects/pi-roam-plugins", "Project"), "pi-roam-plugins");
	assert.equal(projectNameFromPath("/home/pasky/projects/pi-roam-plugins/", "Project"), "pi-roam-plugins");
	assert.equal(projectNameFromPath("/", "Project"), "Project");
	const long = `/tmp/${"a".repeat(NAME_MAX + 20)}`;
	assert.equal(projectNameFromPath(long, "Project").length, NAME_MAX);
});

test("spokenFolder and continuedQuery shorten under home and append trailing separator", () => {
	const home = "/home/pasky";
	assert.equal(spokenFolder("/home/pasky", home), "~");
	assert.equal(spokenFolder("/home/pasky/projects/foo", home), "~/projects/foo");
	assert.equal(spokenFolder("/opt/foo", home), "/opt/foo");
	assert.equal(continuedQuery("/home/pasky", home), "~/");
	assert.equal(continuedQuery("/home/pasky/projects/foo", home), "~/projects/foo/");
	assert.equal(continuedQuery("/", home), "/");
});
