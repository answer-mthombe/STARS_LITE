// services/studentEmail.ts
export function studentEmail(studentNumber: string) {
  const local = studentNumber.trim().toLowerCase().replace(/[^a-z0-9._-]/g, "-");
  return `${local}@stars-students.com`;
}