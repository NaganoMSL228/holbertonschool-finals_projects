const fs = require('fs');
const path = require('path');

const serverPath = '/home/nagano/holbertonschcool-finals_projects/backend/server.js';
let content = fs.readFileSync(serverPath, 'utf-8');

// Find the PATCH appointments endpoint
const patchStart = content.indexOf('app.patch("/api/appointments/:id", async (req, res) => {');
const patchEnd = content.indexOf('app.get("/api/slots"', patchStart);

const newPatchEndpoint = `app.patch("/api/appointments/:id", async (req, res) => {
  const { id } = req.params;
  const { notes, status } = req.body;
  const update = {};

  if (typeof notes === "string") {
    update.notes = notes;
  }
  if (typeof status === "string") {
    update.status = status;
  }

  if (Object.keys(update).length === 0) {
    return res.status(400).json({ error: "Aucune modification valide." });
  }

  // Get the appointment first
  const appointment = await appointmentsDb.findOne({ _id: id });
  if (!appointment) {
    return res.status(404).json({ error: "Rendez-vous introuvable." });
  }

  // If status is being changed to "annulé", free up the slot
  if (update.status === "annulé" && appointment.status !== "annulé") {
    // Find and update the corresponding slot
    const slot = await slotsDb.findOne({
      dateTime: appointment.dateTime,
      advisor: appointment.advisor
    });
    if (slot) {
      await slotsDb.update({ _id: slot._id }, { $set: { booked: false } });
    }
  }

  await appointmentsDb.update({ _id: id }, { $set: update });
  const updated = await appointmentsDb.findOne({ _id: id });
  return res.json(updated);
});

`;

if (patchStart !== -1 && patchEnd !== -1) {
  const newContent = content.substring(0, patchStart) + newPatchEndpoint + content.substring(patchEnd);
  fs.writeFileSync(serverPath, newContent);
  console.log('✅ Cancellation logic added!');
} else {
  console.log('❌ Could not find the endpoints');
}
