const fs = require('fs');
const serverPath = '/home/nagano/holbertonschcool-finals_projects/backend/server.js';
let content = fs.readFileSync(serverPath, 'utf8');

// 1) Update booking endpoint to include slotId in appointment
content = content.replace(
  "await slotsDb.update({ _id: id }, { $set: { booked: true } });\n  const appointment = await appointmentsDb.insert({",
  "await slotsDb.update({ _id: id }, { $set: { booked: true } });\n  const appointment = await appointmentsDb.insert({ slotId: id,"
);

// 2) Update cancellation logic to prefer slotId
content = content.replace(
  "// If status is being changed to \"annulé\", free up the slot\n  if (update.status === \"annulé\" && appointment.status !== \"annulé\") {\n    // Find and update the corresponding slot\n    const slot = await slotsDb.findOne({\n      dateTime: appointment.dateTime,\n      advisor: appointment.advisor\n    });\n    if (slot) {\n      await slotsDb.update({ _id: slot._id }, { $set: { booked: false } });\n    }\n  }",
  "// If status is being changed to \"annulé\", free up the slot\n  if (update.status === \"annulé\" && appointment.status !== \"annulé\") {\n    if (appointment.slotId) {\n      await slotsDb.update({ _id: appointment.slotId }, { $set: { booked: false } });\n    } else {\n      const slot = await slotsDb.findOne({\n        dateTime: appointment.dateTime,\n        advisor: appointment.advisor\n      });\n      if (slot) {\n        await slotsDb.update({ _id: slot._id }, { $set: { booked: false } });\n      }\n    }\n  }"
);

fs.writeFileSync(serverPath, content, 'utf8');
console.log('✅ server.js updated: slotId on booking + cancellation uses slotId fallback');
