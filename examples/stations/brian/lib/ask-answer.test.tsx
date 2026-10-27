import "../testing/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render } from "../../../../packages/renderer/test-support/render"
import * as kit from "tend/kit"

import { SignIn, signInLinkOf } from "./ask-answer"

afterEach(cleanup)

describe("the sign-in link on a secret ask", () => {
	test("a tend whose kit draws the link lends it", () => {
		expect(signInLinkOf(kit)).not.toBeNull()
	})

	test("on a tend whose kit lacks the link, the row still offers the sign-in page and opens it on press", () => {
		expect(signInLinkOf({})).toBeNull()
		const opened: string[] = []
		const view = render(<SignIn link={null} address="https://accounts.google.com/o/oauth2/auth?x" onOpen={(href) => { opened.push(href); }} />)
		fireEvent.click(view.getByRole("button", { name: "Open sign-in page" }));
		expect(opened).toEqual(["https://accounts.google.com/o/oauth2/auth?x"])
	})
})
