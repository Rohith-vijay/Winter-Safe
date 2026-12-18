# Lambda container image: scikit-learn + pandas exceed the 250 MB zip limit, images allow 10 GB.
FROM public.ecr.aws/lambda/python:3.12
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY winter_safe ${LAMBDA_TASK_ROOT}/winter_safe
COPY data ${LAMBDA_TASK_ROOT}/data
COPY models ${LAMBDA_TASK_ROOT}/models
CMD ["winter_safe.api.handler"]
