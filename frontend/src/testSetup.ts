import "@testing-library/jest-dom";

if (typeof window !== "undefined" && typeof window.URL !== "undefined") {
  if (typeof window.URL.createObjectURL !== "function") {
    window.URL.createObjectURL = () => "blob:orbweaver-test";
  }
  if (typeof window.URL.revokeObjectURL !== "function") {
    window.URL.revokeObjectURL = () => {};
  }
}
