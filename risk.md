# RISKS 

# 1. SQL INJECTION IN index.js

in the get /api/orders endpoint there is a risk of sql injection through which one can view the entire orders in the db 

to fix it we can use parameterized queries 
so after using parameterised queries if he uses sql injection the db considers it as a single value the OR will be inside the string and not in the query so it will be returning zero rows
#

# 2. XSS IN app.js
anyone can create orers in the website

in this while fetching the order the js creates a new child element and then appends it to the frontend but if orders contain unwanted malicious script its loaded to the frontend and executed in the users browser which may lead to leak of data of users , etc

to rectify this we can use textContent to display the data fetched instead of innerHTML

now if the xss is done in a field ex customer the script is shown as a plain text instead of executing it

### adding backend validation in this for making orders is necessary which should be fixed
#

# 3. PATH IN services/frontend/serve.js

here based on the users request we are serving the file we are assuming he will ask for only html, css or js files but a hacker can ask for any files like passwd in the root by moving ../ one step backwards and trying to access and coz we are attaching the location sent with root he can access any kind of data inside the /dist or the folder 

to fix this we add pathresolveand checks if the req path is inside the root if not it returns with 403 forbidden status code

and also added nosniff to make sure that browser doesnt guess any filetype and gets it from the header sent to prevent mime sniffing

#

# 4. API HARDCODED IN services/frontend/app.js

to fix it in the nginx level so the request is automatically routed by reverse proxy
so if we give the service name to be api we can remove the entire localhost part and nginx makes a local http connection with api service and gets or puts the info  and returns it to the app.js running in the browser

#

# 5. Stack Traces Exposed in API Errors IN 

e.stack can expose the internal directory structure with the error message to fix it we can log the errors in the server and give the client a generic error message like internal server error and logging in 

#

# 6. ALLOWING CORS IN /services/api/index.js

basically browsers dont allow cors but if set it to empty it allows cross origin requests which is not safe to block this

app.use(cors({ origin: process.env.CORS_ORIGIN || false }));

we add the above line as in if i am using in localhost we can set the CORS_ORIGIN in my .env file and access it like localhost:3000 and 8000 are cors so it will allow and in production its not set and the entire statement is false and cors is not allowed 

#

# 7. HEALTH CHECK in services/api/src/index.js

without checking the db or redis the backend just sends health status ok which might lead to many issues and debugging harder to fix this we will add actual health check for db and ping pong for redis and then send the result

#

# 8. WORKER STATUS BUG in services/worker/src/index.js

worker status was in placed instead of actually checking in the db so fixed it to check from db and set eta to 0 if delivered or set the calculated eta

#

# 9. MIGRATION RERUN FIX IN services/api/src/migration.js

the table was createed inspite of checking if already exist or not so fixed it by storing the sql files created in a seperate schema so if a file is already run and table is cretaed no need to rerun and no error would be caused

#
