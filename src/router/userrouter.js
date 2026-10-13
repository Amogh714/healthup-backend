const express = require("express");
const { User } = require("../models/user");
const { userauth } = require("../middlewares/auth");
const { HttpError } = require("../utils/errors");

const userRouter = express.Router();

// YOUR TASK: the profile routes. userauth has already put the logged-in user
// on req.user, so none of these need an id in the URL.
// Never send password or refreshtoken back (see safeUser in authrouter.js).

//get the logged in user's profile
userRouter.get("/profile",userauth,async(req,res)=>{

})

//edit profile: firstName, lastName, age, gender (not emailId or password)
userRouter.patch("/profile",userauth,async(req,res)=>{

})

//change password: check the old password first, then hash the new one
userRouter.patch("/profile/password",userauth,async(req,res)=>{

})

//delete the account, and the user's workouts, habits and habit logs with it
userRouter.delete("/profile",userauth,async(req,res)=>{

})

module.exports = userRouter;
