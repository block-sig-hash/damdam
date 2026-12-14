import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen} from "@/test-utils";
import Home from "./page";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("public website", () => {
  it("offers separate access and pilot enquiries without sending visitors to registration", () => {
    render(<Home />);
    const access = screen.getByRole("link", {name: "Request early access"});
    const pilot = screen.getByRole("link", {name: "Request a team pilot"});
    for (const link of [access, pilot]) {
      expect(link.getAttribute("href")).toMatch(/^mailto:hello@damdam\.tel\?subject=/);
    }
    expect(access.getAttribute("href")).not.toBe(pilot.getAttribute("href"));
    expect(screen.getByText(/preview · mobile or landline/i)).toBeVisible();
    expect(screen.queryByRole("link", {name: /register/i})).toBeNull();
  });

  it("lets visitors try and reset the local keypad without making a call", () => {
    render(<Home />);
    const display = screen.getByLabelText("Phone number");
    const digit = (name: string) => fireEvent.click(screen.getByRole("button", {name}));
    digit("4");
    digit("4");
    digit("2");
    expect(display).toHaveValue("442");
    digit("Delete last digit");
    expect(display).toHaveValue("44");
    vi.spyOn(window, "confirm").mockReturnValue(true);
    digit("Number tools");
    digit("Clear");
    expect(display).toHaveValue("");
    fireEvent.input(display, {target: {value: "+441632960011"}});
    expect(display).toHaveValue("1632960011");
    const handset = screen.getByRole("button", {name: /call preview/i});
    expect(handset.querySelector("svg")).toBeTruthy();
    fireEvent.click(handset);
    expect(screen.getByText(/no call was placed/i)).toBeVisible();
    expect(document.querySelector('a[href^="tel:"]')).toBeNull();
  });
  it("finds destinations by name or code and keeps the national number separate", () => {
    render(<Home />);
    const field = screen.getByLabelText("Phone number");
    const country = screen.getByRole("button", {name:"United States +1"});
    fireEvent.click(country);
    const query = screen.getByRole("searchbox");
    expect(document.querySelector(".country-item")).toHaveTextContent("United States+1");
    fireEvent.input(query, {target:{value:"+234"}});
    fireEvent.keyDown(query, {key:"Enter"});
    expect(country).toHaveAccessibleName("Nigeria +234");
    fireEvent.input(field, {target:{value:"08031234567"}});
    expect(field).toHaveValue("8031234567");
    fireEvent.click(country);
    fireEvent.input(query, {target:{value:"UK"}});
    fireEvent.keyDown(query, {key:"Enter"});
    expect(country).toHaveAccessibleName("United Kingdom +44");
    expect(field).toHaveValue("8031234567");
    fireEvent.input(field, {target:{value:"+16845550123"}});
    expect(country).toHaveAccessibleName("American Samoa +1-684");
    expect(field).toHaveValue("5550123");
    fireEvent.click(country);
    fireEvent.keyDown(query, {key:"Escape"});
    expect(country).toHaveFocus();
  });
  it("blocks a stale preview after an invalid paste", () => {
    render(<Home />);
    const field = screen.getByLabelText("Phone number");
    fireEvent.input(field, {target:{value:"+441632960011"}});
    fireEvent.paste(field, {clipboardData:{getData:() => "text 123"}});
    fireEvent.click(screen.getByRole("button", {name:/call preview/i}));
    expect(screen.getByRole("status")).toHaveTextContent("Enter a number");
    expect(document.querySelector('a[href^="tel:"]')).toBeNull();
  });
});
