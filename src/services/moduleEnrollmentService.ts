
import { getDataSource } from "@/services/dataSource";
import {
  getModuleById,
  getModuleByClassCode,
  updateModuleEnrollment,
} from "@/services/supabase/moduleRepository";

import {
  getStudentById,
  getStudentsByStudentNumbers,
  updateRegisteredModules,
} from "@/services/supabase/studentRepository";

import { mockDB } from "@/mockDB/mockDBService";
import { useMockDbVersionStore } from "@/store/mockDbVersionStore";
import { StudentModel } from "@/models/Student";

function bump() {
  useMockDbVersionStore.getState().bump();
}

function uniqueIds(ids: string[]): string[] {
  return Array.from(new Set(ids.filter(Boolean)));
}

export const moduleEnrollmentService = {
  // ============================================================
  // STUDENT JOINS A MODULE USING A CLASS CODE
  // ============================================================
  async joinByClassCode(studentId: string, rawCode: string) {
    const code = rawCode.trim().toUpperCase();

    if (!code) {
      throw new Error("Please enter a class code.");
    }

    if (getDataSource() === "supabase") {
      const mod = await getModuleByClassCode(code);

      if (!mod) {
        throw new Error(
          `No module was found with class code "${code}". Please check the code and try again.`
        );
      }

      const stu = await getStudentById(studentId);

      if (!stu) {
        throw new Error("Your student profile could not be found.");
      }

      const enrolled = mod.enrolledStudents || [];
      const pending = mod.pendingRequests || [];

      if (enrolled.includes(studentId)) {
        throw new Error("You are already enrolled in this module.");
      }

      if (pending.includes(studentId)) {
        throw new Error("You have already requested to join this module.");
      }

      const enrolledStudents = [...enrolled, studentId];

      const registeredModules = uniqueIds([
        ...(stu.registeredModules || []),
        mod.id,
      ]);

      await updateModuleEnrollment(mod.id, enrolledStudents);
      await updateRegisteredModules(studentId, registeredModules);

      return {
        ...mod,
        enrolledStudents,
      };
    }

    const mod = mockDB.list("modules").find(
      (m) => m.classCode.toUpperCase() === code
    );

    if (!mod) {
      throw new Error("Invalid class code.");
    }

    const stu = mockDB.read("students", studentId);

    if (!stu) {
      throw new Error("Student not found.");
    }

    if (mod.enrolledStudents.includes(studentId)) {
      throw new Error("You are already enrolled in this module.");
    }

    if (mod.pendingRequests.includes(studentId)) {
      throw new Error("You have already requested to join this module.");
    }

    const enrolled = [...mod.enrolledStudents, studentId];

    mockDB.update("modules", mod.id, {
      enrolledStudents: enrolled,
    });

    const registeredModules = uniqueIds([
      ...(stu.registeredModules || []),
      mod.id,
    ]);

    mockDB.update("students", studentId, {
      registeredModules,
    });

    bump();

    return mockDB.read("modules", mod.id)!;
  },

  // ============================================================
  // STUDENT REQUESTS TO JOIN A MODULE
  // ============================================================
  async requestJoin(studentId: string, moduleId: string) {
    if (getDataSource() === "supabase") {
      const mod = await getModuleById(moduleId);

      if (!mod) {
        throw new Error("Module not found.");
      }

      const enrolled = mod.enrolledStudents || [];
      const pending = mod.pendingRequests || [];

      if (enrolled.includes(studentId)) {
        throw new Error("You are already enrolled in this module.");
      }

      if (pending.includes(studentId)) {
        return;
      }

      const pendingRequests = uniqueIds([
        ...pending,
        studentId,
      ]);

      await updateModuleEnrollment(
        moduleId,
        enrolled,
        pendingRequests
      );

      return;
    }

    const mod = mockDB.read("modules", moduleId);

    if (!mod) {
      throw new Error("Module not found.");
    }

    if (mod.enrolledStudents.includes(studentId)) {
      throw new Error("You are already enrolled in this module.");
    }

    if (mod.pendingRequests.includes(studentId)) {
      return;
    }

    mockDB.update("modules", moduleId, {
      pendingRequests: uniqueIds([
        ...mod.pendingRequests,
        studentId,
      ]),
    });

    bump();
  },

  // ============================================================
  // LECTURER ACCEPTS A STUDENT REQUEST
  // ============================================================
  async acceptPending(moduleId: string, studentId: string) {
    if (getDataSource() === "supabase") {
      const mod = await getModuleById(moduleId);

      if (!mod) {
        throw new Error("Module not found.");
      }

      const enrolled = mod.enrolledStudents || [];
      const pending = mod.pendingRequests || [];

      const pendingRequests = pending.filter(
        (id) => id !== studentId
      );

      const enrolledStudents = enrolled.includes(studentId)
        ? enrolled
        : [...enrolled, studentId];

      await updateModuleEnrollment(
        moduleId,
        enrolledStudents,
        pendingRequests
      );

      const stu = await getStudentById(studentId);

      if (stu) {
        const registeredModules = uniqueIds([
          ...(stu.registeredModules || []),
          moduleId,
        ]);

        await updateRegisteredModules(
          studentId,
          registeredModules
        );
      }

      return;
    }

    const mod = mockDB.read("modules", moduleId);

    if (!mod) {
      throw new Error("Module not found.");
    }

    const pendingRequests = mod.pendingRequests.filter(
      (id) => id !== studentId
    );

    const enrolledStudents = mod.enrolledStudents.includes(studentId)
      ? mod.enrolledStudents
      : [...mod.enrolledStudents, studentId];

    mockDB.update("modules", moduleId, {
      pendingRequests,
      enrolledStudents,
    });

    const stu = mockDB.read("students", studentId);

    if (stu) {
      mockDB.update("students", studentId, {
        registeredModules: uniqueIds([
          ...(stu.registeredModules || []),
          moduleId,
        ]),
      });
    }

    bump();
  },

  // ============================================================
  // LECTURER REJECTS A STUDENT REQUEST
  // ============================================================
  async rejectPending(moduleId: string, studentId: string) {
    if (getDataSource() === "supabase") {
      const mod = await getModuleById(moduleId);

      if (!mod) {
        throw new Error("Module not found.");
      }

      const pendingRequests = (
        mod.pendingRequests || []
      ).filter((id) => id !== studentId);

      await updateModuleEnrollment(
        moduleId,
        mod.enrolledStudents || [],
        pendingRequests
      );

      return;
    }

    const mod = mockDB.read("modules", moduleId);

    if (!mod) {
      throw new Error("Module not found.");
    }

    mockDB.update("modules", moduleId, {
      pendingRequests: mod.pendingRequests.filter(
        (id) => id !== studentId
      ),
    });

    bump();
  },

  // ============================================================
  // LECTURER MANUALLY ADDS ONE STUDENT
  // ============================================================
  async manualAddStudent(moduleId: string, studentId: string) {
    if (!studentId.trim()) {
      throw new Error("Please provide a student ID.");
    }

    if (getDataSource() === "supabase") {
      const mod = await getModuleById(moduleId);
      const stu = await getStudentById(studentId);

      if (!mod || !stu) {
        throw new Error("Module or student not found.");
      }

      const enrolled = mod.enrolledStudents || [];

      if (enrolled.includes(studentId)) {
        return;
      }

      const enrolledStudents = [
        ...enrolled,
        studentId,
      ];

      const pendingRequests = (
        mod.pendingRequests || []
      ).filter((id) => id !== studentId);

      const registeredModules = uniqueIds([
        ...(stu.registeredModules || []),
        moduleId,
      ]);

      await updateModuleEnrollment(
        moduleId,
        enrolledStudents,
        pendingRequests
      );

      await updateRegisteredModules(
        studentId,
        registeredModules
      );

      return;
    }

    const mod = mockDB.read("modules", moduleId);
    const stu = mockDB.read("students", studentId);

    if (!mod || !stu) {
      throw new Error("Module or student not found.");
    }

    if (mod.enrolledStudents.includes(studentId)) {
      return;
    }

    mockDB.update("modules", moduleId, {
      enrolledStudents: [
        ...mod.enrolledStudents,
        studentId,
      ],
      pendingRequests: mod.pendingRequests.filter(
        (id) => id !== studentId
      ),
    });

    mockDB.update("students", studentId, {
      registeredModules: uniqueIds([
        ...(stu.registeredModules || []),
        moduleId,
      ]),
    });

    bump();
  },

  // ============================================================
  // BULK ENROLMENT FROM EXCEL OR CSV
  // ============================================================
  async bulkAddStudents(
    moduleId: string,
    studentNumbers: string[]
  ): Promise<{
    added: number;
    alreadyEnrolled: number;
    notFound: string[];
  }> {
    const numbers = uniqueIds(
      studentNumbers.map((number) => number.trim())
    );

    if (numbers.length === 0) {
      throw new Error(
        "No valid student numbers were provided."
      );
    }

    // ----------------------------------------------------------
    // SUPABASE BULK ENROLMENT
    // ----------------------------------------------------------
    if (getDataSource() === "supabase") {
      const mod = await getModuleById(moduleId);

      if (!mod) {
        throw new Error("Module not found.");
      }

      const enrolled = mod.enrolledStudents || [];
      const pending = mod.pendingRequests || [];

      // Find all student records using their student numbers.
      const students: StudentModel[] =
  await getStudentsByStudentNumbers(numbers);

      const foundNumbers = new Set(
        students.map((student) =>
          student.studentNumber.trim()
        )
      );

      const notFound = numbers.filter(
        (number) => !foundNumbers.has(number)
      );

      // Separate existing enrolments from new enrolments.
      const alreadyEnrolled = students.filter((student) =>
        enrolled.includes(student.id)
      );

      const toAdd = students.filter(
        (student) => !enrolled.includes(student.id)
      );

      if (toAdd.length === 0) {
        return {
          added: 0,
          alreadyEnrolled: alreadyEnrolled.length,
          notFound,
        };
      }

      // Prepare new module and student records.
      const newStudentIds = toAdd.map(
        (student) => student.id
      );

      const enrolledStudents = uniqueIds([
        ...enrolled,
        ...newStudentIds,
      ]);

      const pendingRequests = pending.filter(
        (id) => !newStudentIds.includes(id)
      );

      // Keep track of updated student records so we can
      // attempt to restore them if the module update fails.
      const updatedStudents: Array<{
        id: string;
        previousModules: string[];
      }> = [];

      try {
        // Update the registered modules for every student.
        for (const student of toAdd) {
          const previousModules = [
            ...(student.registeredModules || []),
          ];

          const registeredModules = uniqueIds([
            ...previousModules,
            moduleId,
          ]);

          await updateRegisteredModules(
            student.id,
            registeredModules
          );

          updatedStudents.push({
            id: student.id,
            previousModules,
          });
        }

        // Update the module enrolment list.
        await updateModuleEnrollment(
          moduleId,
          enrolledStudents,
          pendingRequests
        );
      } catch (error) {
        console.error(
          "Bulk enrolment failed. Attempting rollback:",
          error
        );

        // Restore student module lists where possible.
        for (const student of updatedStudents) {
          try {
            await updateRegisteredModules(
              student.id,
              student.previousModules
            );
          } catch (rollbackError) {
            console.error(
              `Could not restore student ${student.id}:`,
              rollbackError
            );
          }
        }

        throw error;
      }

      return {
        added: toAdd.length,
        alreadyEnrolled: alreadyEnrolled.length,
        notFound,
      };
    }

    // ----------------------------------------------------------
    // MOCK DATABASE BULK ENROLMENT
    // ----------------------------------------------------------
    const mod = mockDB.read("modules", moduleId);

    if (!mod) {
      throw new Error("Module not found.");
    }

    const students = mockDB.list("students").filter(
      (student) => numbers.includes(student.studentNumber.trim())
    );

    const foundNumbers = new Set(
      students.map((student) => student.studentNumber.trim())
    );

    const notFound = numbers.filter(
      (number) => !foundNumbers.has(number)
    );

    const alreadyEnrolled = students.filter((student) =>
      mod.enrolledStudents.includes(student.id)
    );

    const toAdd = students.filter(
      (student) => !mod.enrolledStudents.includes(student.id)
    );

    if (toAdd.length === 0) {
      return {
        added: 0,
        alreadyEnrolled: alreadyEnrolled.length,
        notFound,
      };
    }

    const newStudentIds = toAdd.map(
      (student) => student.id
    );

    // Update each student's registered modules.
    for (const student of toAdd) {
      mockDB.update("students", student.id, {
        registeredModules: uniqueIds([
          ...(student.registeredModules || []),
          moduleId,
        ]),
      });
    }

    // Update the module enrolment and remove accepted
    // students from its pending requests.
    mockDB.update("modules", moduleId, {
      enrolledStudents: uniqueIds([
        ...mod.enrolledStudents,
        ...newStudentIds,
      ]),
      pendingRequests: mod.pendingRequests.filter(
        (id) => !newStudentIds.includes(id)
      ),
    });

    bump();

    return {
      added: toAdd.length,
      alreadyEnrolled: alreadyEnrolled.length,
      notFound,
    };
  },
};
